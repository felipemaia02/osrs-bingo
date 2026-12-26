import re
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Path, Query, Request, UploadFile, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import RedirectResponse, Response
from pydantic import ValidationError

from app.core.config import settings
from app.core.storage import ScreenshotStorage
from app.modules.audit.decorator import audited
from app.modules.auth.dependencies import AdminDependency, UserDependency
from app.modules.auth.schemas import CurrentUser
from app.modules.boards.repository import BoardRepository
from app.modules.boards.schemas import MAX_BOARD_POSITIONS
from app.modules.bots.dependencies import BotCallerDependency, RequiredBotDependency
from app.modules.events.repository import EventRepository
from app.modules.players.repository import PlayerRepository
from app.modules.scoring.adjustment_repository import AdjustmentRepository
from app.modules.submissions.repository import SubmissionRepository
from app.modules.submissions.schemas import (
    NOTE_MAX_LENGTH,
    OwnSubmissionsResponse,
    ProofChecklist,
    ReviewQueueQuery,
    ReviewQueueResponse,
    SubmissionAccept,
    SubmissionHold,
    SubmissionKind,
    SubmissionReject,
    SubmissionResponse,
    TileHistoryResponse,
)
from app.modules.submissions.service import SubmissionService
from app.modules.teams.repository import TeamRepository

# Matched by RequestSafetyMiddleware to allow screenshot-sized bodies on these routes only.
UPLOAD_PATH_PATTERN = re.compile(
    r"/bot/events/[^/]+/submissions|/submissions/[^/]+/screenshot|/admin/cards/artwork"
    r"|/profile/me/character|/admin/users/[^/]+/character"
)
# The site submit route takes several screenshots at once (feature 093).
SUBMISSION_UPLOAD_PATH_PATTERN = re.compile(r"/events/[^/]+/submissions")
MULTIPART_OVERHEAD_BYTES = 64 * 1024
ITEM_NAME_MAX_LENGTH = 120
# The "Check your screenshot" answers as JSON (feature 120): a few short keys.
PROOF_MAX_LENGTH = 1000

player_router = APIRouter(tags=["submissions"])
bot_router = APIRouter(prefix="/bot", tags=["submissions"])
admin_router = APIRouter(prefix="/admin", tags=["submissions"])


async def get_submission_service(request: Request) -> SubmissionService:
    database = request.app.state.db_client.database
    storage: ScreenshotStorage = request.app.state.screenshot_storage
    return SubmissionService(
        SubmissionRepository(database),
        EventRepository(database),
        PlayerRepository(database),
        TeamRepository(database),
        BoardRepository(database),
        storage,
        settings,
        AdjustmentRepository(database),
    )


SubmissionServiceDependency = Annotated[SubmissionService, Depends(get_submission_service)]


@player_router.post(
    "/events/{event_id}/submissions",
    response_model=SubmissionResponse,
    status_code=status.HTTP_201_CREATED,
)
@audited("submission.created")
async def submit(
    event_id: str,
    user: UserDependency,
    service: SubmissionServiceDependency,
    bot: BotCallerDependency,
    kind: Annotated[SubmissionKind, Form()],
    position: Annotated[int, Form(ge=1, le=MAX_BOARD_POSITIONS)],
    screenshot: Annotated[list[UploadFile], File()],
    drop_key: Annotated[str | None, Form(max_length=120)] = None,
    note: Annotated[str | None, Form(max_length=NOTE_MAX_LENGTH)] = None,
    new_drop_confirmed: Annotated[bool, Form()] = False,
    proof: Annotated[str | None, Form(max_length=PROOF_MAX_LENGTH)] = None,
) -> SubmissionResponse:
    """Site and bots (048); bots can also send just the item name to the bot route (072).
    `screenshot` can be repeated: several images in one submission (093).
    `new_drop_confirmed`: the player says it isn't the drop DropTracker already sent (099).
    `proof`: the "Check your screenshot" answers as JSON (feature 120)."""
    checklist = _proof_checklist(proof)
    files = [await file.read(settings.max_screenshot_bytes + 1) for file in screenshot]
    bot_key_name = bot.key.name if bot else None
    return await service.submit(
        event_id,
        user,
        kind,
        position,
        drop_key,
        note,
        files,
        bot_key_name,
        new_drop_confirmed,
        proof=checklist,
    )


def _proof_checklist(proof: str | None) -> ProofChecklist | None:
    if not proof:
        return None
    try:
        return ProofChecklist.model_validate_json(proof)
    except ValidationError as error:
        raise RequestValidationError(error.errors(include_url=False)) from error


@bot_router.post(
    "/events/{event_id}/submissions",
    response_model=SubmissionResponse,
    status_code=status.HTTP_201_CREATED,
)
@audited("submission.created")
async def bot_submit(
    event_id: str,
    bot: RequiredBotDependency,
    user: UserDependency,
    service: SubmissionServiceDependency,
    item: Annotated[str, Form(min_length=1, max_length=ITEM_NAME_MAX_LENGTH)],
    screenshot: Annotated[UploadFile, File()],
    position: Annotated[int | None, Form(ge=1, le=MAX_BOARD_POSITIONS)] = None,
    note: Annotated[str | None, Form(max_length=NOTE_MAX_LENGTH)] = None,
) -> SubmissionResponse:
    """Bot keys with `submissions:write` only, acting for `X-Acting-User` (feature 072).

    The API finds the tile from the item name; `position` only picks between several."""
    data = await screenshot.read(settings.max_screenshot_bytes + 1)
    return await service.submit_item(event_id, user, item, position, note, data, bot.key.name)


@player_router.get("/events/{event_id}/submissions/me", response_model=OwnSubmissionsResponse)
async def own_submissions(
    event_id: str, user: UserDependency, service: SubmissionServiceDependency
) -> OwnSubmissionsResponse:
    return await service.own(event_id, user)


@player_router.get("/submissions/{submission_id}/screenshot")
async def screenshot(
    submission_id: str, user: UserDependency, service: SubmissionServiceDependency
) -> Response:
    return await _serve_screenshot(service, submission_id, user, 0)


@player_router.get("/submissions/{submission_id}/screenshots/{index}")
async def screenshot_at(
    submission_id: str,
    index: Annotated[int, Path(ge=0)],
    user: UserDependency,
    service: SubmissionServiceDependency,
) -> Response:
    """One of the images of a submission sent with several (feature 093), 0-based."""
    return await _serve_screenshot(service, submission_id, user, index)


async def _serve_screenshot(
    service: SubmissionService, submission_id: str, user: CurrentUser, index: int
) -> Response:
    url, data, content_type = await service.screenshot(submission_id, user, index)
    if url is not None:
        return RedirectResponse(url, status_code=status.HTTP_307_TEMPORARY_REDIRECT)
    return Response(
        content=data,
        media_type=content_type,
        headers={"Cache-Control": "private, no-store"},
    )


@player_router.post("/submissions/{submission_id}/screenshot", response_model=SubmissionResponse)
@audited("submission.screenshot_added", resource_id="submission_id")
async def attach_screenshot(
    submission_id: str,
    user: UserDependency,
    service: SubmissionServiceDependency,
    screenshot: Annotated[UploadFile, File()],
) -> SubmissionResponse:
    data = await screenshot.read(settings.max_screenshot_bytes + 1)
    return await service.attach_screenshot(submission_id, user, data)


@admin_router.get("/events/{event_id}/submissions", response_model=ReviewQueueResponse)
async def review_queue(
    event_id: str,
    reviewer: UserDependency,
    service: SubmissionServiceDependency,
    query: Annotated[ReviewQueueQuery, Query()],
) -> ReviewQueueResponse:
    return await service.queue(event_id, query, reviewer)


@admin_router.post("/submissions/{submission_id}/accept", response_model=SubmissionResponse)
@audited("submission.accepted", resource_id="submission_id")
async def accept(
    submission_id: str,
    reviewer: UserDependency,
    service: SubmissionServiceDependency,
    choice: SubmissionAccept | None = None,
) -> SubmissionResponse:
    return await service.accept(submission_id, reviewer, choice)


@admin_router.post("/submissions/{submission_id}/reject", response_model=SubmissionResponse)
@audited("submission.rejected", resource_id="submission_id")
async def reject(
    submission_id: str,
    payload: SubmissionReject,
    reviewer: UserDependency,
    service: SubmissionServiceDependency,
) -> SubmissionResponse:
    return await service.reject(submission_id, payload, reviewer)


@admin_router.post("/submissions/{submission_id}/revert", response_model=SubmissionResponse)
@audited("submission.reverted", resource_id="submission_id")
async def revert(
    submission_id: str,
    payload: SubmissionReject,
    admin: AdminDependency,
    service: SubmissionServiceDependency,
) -> SubmissionResponse:
    return await service.revert(submission_id, payload, admin)


@admin_router.post("/submissions/{submission_id}/hold", response_model=SubmissionResponse)
@audited("submission.held", resource_id="submission_id")
async def hold(
    submission_id: str,
    reviewer: UserDependency,
    service: SubmissionServiceDependency,
    payload: SubmissionHold | None = None,
) -> SubmissionResponse:
    return await service.hold(submission_id, payload or SubmissionHold(), reviewer)


@admin_router.post("/submissions/{submission_id}/release", response_model=SubmissionResponse)
@audited("submission.released", resource_id="submission_id")
async def release(
    submission_id: str,
    reviewer: UserDependency,
    service: SubmissionServiceDependency,
) -> SubmissionResponse:
    return await service.release(submission_id, reviewer)


@admin_router.post("/submissions/{submission_id}/revert-to-hold", response_model=SubmissionResponse)
@audited("submission.reverted_to_hold", resource_id="submission_id")
async def revert_to_hold(
    submission_id: str,
    admin: AdminDependency,
    service: SubmissionServiceDependency,
    payload: SubmissionHold | None = None,
) -> SubmissionResponse:
    return await service.revert_to_hold(submission_id, payload or SubmissionHold(), admin)


@admin_router.post(
    "/submissions/{submission_id}/revert-rejection", response_model=SubmissionResponse
)
@audited("submission.rejection_reverted", resource_id="submission_id")
async def revert_rejection(
    submission_id: str,
    admin: AdminDependency,
    service: SubmissionServiceDependency,
) -> SubmissionResponse:
    return await service.revert_rejection(submission_id, admin)


@admin_router.get("/submissions/{submission_id}/tile-history", response_model=TileHistoryResponse)
async def tile_history(
    submission_id: str,
    reviewer: UserDependency,
    service: SubmissionServiceDependency,
    position: int | None = None,
) -> TileHistoryResponse:
    return await service.tile_history(submission_id, reviewer, position)
