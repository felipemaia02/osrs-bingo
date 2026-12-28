import logging
from collections.abc import AsyncGenerator, Awaitable, Callable
from contextlib import asynccontextmanager
from time import perf_counter
from typing import Any
from uuid import uuid4

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.requests import Request
from starlette.responses import Response

from app.core.config import settings
from app.core.exceptions import AppException, app_exception_handler
from app.core.logging import OAuthAccessLogFilter, get_logger, log_event
from app.core.storage import build_storage, uses_bucket
from app.database.indexes import IndexManager
from app.database.mongodb import DatabaseClient
from app.modules.activity.router import admin_router as admin_activity_router
from app.modules.activity.router import player_router as activity_router
from app.modules.administration.repository import AdministrationRepository
from app.modules.administration.router import router as administration_router
from app.modules.audit.router import admin_router as admin_audit_router
from app.modules.audit.router import bot_router as bot_audit_router
from app.modules.auth.router import router as auth_router
from app.modules.balance.router import router as balance_router
from app.modules.boards.repository import BoardRepository
from app.modules.boards.router import admin_router as admin_boards_router
from app.modules.boards.router import public_router as public_boards_router
from app.modules.bots.dependencies import current_bot
from app.modules.bots.gate import bot_gate
from app.modules.droptracker.bingo import DropTrackerBingo
from app.modules.droptracker.client import DropTrackerClient
from app.modules.droptracker.poller import DropTrackerPoller
from app.modules.droptracker.repository import DropRepository
from app.modules.droptracker.router import router as droptracker_router
from app.modules.droptracker.service import DropTrackerService
from app.modules.droptracker.window import EventWindows
from app.modules.events.repository import EventRepository
from app.modules.events.router import router as events_router
from app.modules.infographics.router import (
    INFOGRAPHIC_UPLOAD_PATH_PATTERN,
    MAX_PLAYER_GP_BYTES,
    PLAYER_GP_PATH_PATTERN,
    STAT_UPLOAD_PATH_PATTERN,
)
from app.modules.infographics.router import router as infographics_router
from app.modules.items.client import WikiItemClient
from app.modules.items.quests import QuestPointClient, QuestPointService
from app.modules.items.repository import ItemRepository
from app.modules.items.router import router as items_router
from app.modules.items.service import ItemService
from app.modules.items.syncer import ItemSyncer
from app.modules.maintenance.gate import maintenance_gate
from app.modules.maintenance.router import router as maintenance_router
from app.modules.players.repository import PlayerRepository
from app.modules.players.router import bot_roster_router
from app.modules.players.router import router as players_router
from app.modules.profiles.router import router as profile_router
from app.modules.profiles.wom import WomClient
from app.modules.scoring.adjustment_repository import AdjustmentRepository
from app.modules.scoring.router import admin_router as admin_scoring_router
from app.modules.scoring.router import player_router as scoring_router
from app.modules.scoring.service import ScoringService
from app.modules.security.middleware import RequestSafetyMiddleware
from app.modules.submissions.repository import SubmissionRepository
from app.modules.submissions.router import (
    MULTIPART_OVERHEAD_BYTES,
    SUBMISSION_UPLOAD_PATH_PATTERN,
    UPLOAD_PATH_PATTERN,
)
from app.modules.submissions.router import admin_router as admin_submissions_router
from app.modules.submissions.router import bot_router as bot_submissions_router
from app.modules.submissions.router import player_router as submissions_router
from app.modules.teams.repository import TeamRepository
from app.modules.teams.router import router as teams_router
from app.modules.tiles.router import artwork_router, wiki_router
from app.modules.tiles.router import router as tiles_router

logger = get_logger(__name__)
logging.getLogger("uvicorn.access").addFilter(OAuthAccessLogFilter())


def start_droptracker(database: Any) -> DropTrackerPoller | None:
    """Starts the poller when both flags are on and a key is set (029, 030); it only requests
    drops around an event (feature 135)."""
    if not settings.droptracker_ingest_enabled:
        return None
    if not settings.droptracker_api_key.get_secret_value():
        log_event(logger, 30, "droptracker_enabled_without_key")
        return None
    if not settings.droptracker_bingo_enabled:
        # Only bingo drops are stored (094): without the bingo there is nothing to request.
        log_event(logger, 30, "droptracker_enabled_without_bingo")
        return None
    drops = DropRepository(database)
    service = DropTrackerService(drops, DropTrackerClient(settings), settings)
    events, players = EventRepository(database), PlayerRepository(database)
    boards, submissions = BoardRepository(database), SubmissionRepository(database)
    scoring = ScoringService(
        events,
        boards,
        TeamRepository(database),
        players,
        submissions,
        AdjustmentRepository(database),
    )
    bingo = DropTrackerBingo(drops, players, submissions, scoring)
    windows = EventWindows(events, boards, settings)
    poller = DropTrackerPoller(service, drops, settings, windows, bingo)
    poller.start()
    return poller


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    log_event(logger, 20, "application_starting")
    db_client = DatabaseClient()
    try:
        await db_client.connect(settings)
        app.state.db_client = db_client
        app.state.screenshot_storage = build_storage(settings)
        app.state.wom_client = WomClient(settings)
        if settings.app_env != "development" and not uses_bucket(settings):
            # A container folder is wiped on every deploy: screenshots would be lost.
            log_event(logger, 30, "screenshot_storage_local_outside_development")
        await IndexManager().ensure_all(db_client.database)
        await AdministrationRepository(db_client.database).initialize(settings.admin_discord_ids)
        app.state.droptracker_poller = start_droptracker(db_client.database)
        app.state.item_syncer = ItemSyncer(
            ItemService(ItemRepository(db_client.database), WikiItemClient()),
            QuestPointService(db_client.database, QuestPointClient()),
        )
        app.state.item_syncer.start()
        log_event(logger, 20, "application_ready")
        yield
    finally:
        log_event(logger, 20, "application_stopping")
        if hasattr(app.state, "wom_client"):
            await app.state.wom_client.close()
        poller = getattr(app.state, "droptracker_poller", None)
        if poller is not None:
            await poller.stop()
        syncer = getattr(app.state, "item_syncer", None)
        if syncer is not None:
            await syncer.stop()
        await db_client.disconnect()


async def request_logging(
    request: Request, call_next: Callable[[Request], Awaitable[Response]]
) -> Response:
    request_id = request.headers.get("X-Request-ID", str(uuid4()))
    started = perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        log_event(
            logger,
            40,
            "request_failed",
            request_id=request_id,
            method=request.method,
            path=request.url.path,
        )
        raise
    duration_ms = round((perf_counter() - started) * 1000, 2)
    response.headers["X-Request-ID"] = request_id
    level = 40 if response.status_code >= 500 else 30 if response.status_code >= 400 else 20
    log_event(
        logger,
        level,
        "request_completed",
        request_id=request_id,
        method=request.method,
        path=request.url.path,
        status=response.status_code,
        duration_ms=duration_ms,
        **bot_log_fields(request),
    )
    return response


def bot_log_fields(request: Request) -> dict[str, str]:
    """Audit trail for bot requests (feature 048): the key's name, never the key."""
    bot = current_bot(request)
    if bot is None:
        return {}
    fields = {"bot_key": bot.key.name}
    if bot.acting_discord_id is not None:
        fields["acting_discord_id"] = bot.acting_discord_id
    return fields


def docs_url(path: str) -> str | None:
    """API docs are only served in development (feature 048)."""
    return path if settings.app_env == "development" else None


app = FastAPI(
    dependencies=[Depends(maintenance_gate), Depends(bot_gate)],
    docs_url=docs_url("/docs"),
    redoc_url=docs_url("/redoc"),
    openapi_url=docs_url("/openapi.json"),
    title="OSRS Bingo API",
    version="0.1.0",
    description="Platform for managing OSRS Bingo events",
    lifespan=lifespan,
)

app.middleware("http")(request_logging)

app.add_middleware(
    RequestSafetyMiddleware,
    max_body_bytes=settings.max_request_body_bytes,
    upload_limits=[
        (UPLOAD_PATH_PATTERN, settings.max_screenshot_bytes + MULTIPART_OVERHEAD_BYTES),
        (
            INFOGRAPHIC_UPLOAD_PATH_PATTERN,
            settings.max_screenshot_bytes + MULTIPART_OVERHEAD_BYTES,
        ),
        (PLAYER_GP_PATH_PATTERN, MAX_PLAYER_GP_BYTES),
        # A stat brings two images: its card and its infographic (127).
        (STAT_UPLOAD_PATH_PATTERN, 2 * settings.max_screenshot_bytes + MULTIPART_OVERHEAD_BYTES),
        (
            SUBMISSION_UPLOAD_PATH_PATTERN,
            settings.max_submission_upload_bytes + MULTIPART_OVERHEAD_BYTES,
        ),
    ],
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.add_exception_handler(AppException, app_exception_handler)  # type: ignore[arg-type]
app.include_router(events_router)
app.include_router(auth_router)
app.include_router(administration_router)
app.include_router(teams_router)
app.include_router(players_router)
app.include_router(bot_roster_router)
app.include_router(tiles_router)
app.include_router(wiki_router)
app.include_router(artwork_router)
app.include_router(public_boards_router)
app.include_router(admin_boards_router)
app.include_router(submissions_router)
app.include_router(bot_submissions_router)
app.include_router(admin_submissions_router)
app.include_router(scoring_router)
app.include_router(admin_scoring_router)
app.include_router(infographics_router)
app.include_router(profile_router)
app.include_router(maintenance_router)
app.include_router(droptracker_router)
app.include_router(items_router)
app.include_router(balance_router)
app.include_router(admin_audit_router)
app.include_router(bot_audit_router)
app.include_router(activity_router)
app.include_router(admin_activity_router)


@app.get("/health", tags=["infra"])
async def health() -> dict[str, str]:
    """Basic liveness probe."""
    log_event(logger, 20, "health_check_requested")
    return {"status": "ok"}
