from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response

from app.modules.audit.decorator import audited
from app.modules.auth.dependencies import AdminDependency, UserDependency
from app.modules.boards.repository import BoardRepository
from app.modules.events.repository import EventRepository
from app.modules.infographics.router import ImageVersion, InfographicServiceDependency
from app.modules.infographics.service import InfographicService
from app.modules.players.repository import PlayerRepository
from app.modules.profiles.character_routes import (
    CharacterServiceDependency,
    character_response,
)
from app.modules.profiles.repository import ProfileRepository
from app.modules.scoring.adjustment_repository import AdjustmentRepository
from app.modules.scoring.estimate_service import (
    EhbRate,
    EstimatePreview,
    EstimateService,
    WikiDropRate,
)
from app.modules.scoring.estimates import Estimate
from app.modules.scoring.schemas import (
    PodiumResponse,
    ProgressAdjustmentCreate,
    ProgressAdjustmentResponse,
    RankingResponse,
    TeamHomeResponse,
    TeamScoreResponse,
)
from app.modules.scoring.service import ScoringService
from app.modules.submissions.repository import SubmissionRepository
from app.modules.teams.repository import TeamRepository

player_router = APIRouter(tags=["scoring"])
admin_router = APIRouter(prefix="/admin", tags=["scoring"])


async def get_scoring_service(request: Request) -> ScoringService:
    database = request.app.state.db_client.database
    return ScoringService(
        EventRepository(database),
        BoardRepository(database),
        TeamRepository(database),
        PlayerRepository(database),
        SubmissionRepository(database),
        AdjustmentRepository(database),
        ProfileRepository(database),
    )


ScoringServiceDependency = Annotated[ScoringService, Depends(get_scoring_service)]


@player_router.get("/events/{event_id}/score/me", response_model=TeamScoreResponse)
async def own_team_score(
    event_id: str, user: UserDependency, service: ScoringServiceDependency
) -> TeamScoreResponse:
    return await service.own_team(event_id, user)


@player_router.get("/events/{event_id}/podium", response_model=PodiumResponse)
async def podium(
    event_id: str,
    service: ScoringServiceDependency,
    infographics: InfographicServiceDependency,
) -> PodiumResponse:
    """Public, no login: top 3, their board and contributors for 7 days after the event finishes
    (071, 125, 127), with the uploaded images (126)."""
    return await _with_images(await service.podium(event_id), infographics)


async def _with_images(podium: PodiumResponse, infographics: InfographicService) -> PodiumResponse:
    uploaded = await infographics.published(
        podium.event_id, {team.team_id for team in podium.teams}
    )
    return podium.model_copy(
        update={
            "infographics": uploaded.tiles,
            "fixed": uploaded.fixed,
            "images": uploaded.images,
            "gp_made": uploaded.gp_made,
            "gp_players": uploaded.gp_players,
            "logos": uploaded.logos,
        }
    )


@player_router.get("/events/{event_id}/podium/infographics/{infographic_id}")
async def podium_infographic(
    event_id: str,
    infographic_id: str,
    service: ScoringServiceDependency,
    infographics: InfographicServiceDependency,
    version: ImageVersion,
) -> Response:
    """Public while the podium is; a tile infographic only while its team is on it (126)."""
    team_id = await infographics.owner_team(event_id, infographic_id)
    await service.require_podium_team(event_id, team_id)
    return character_response(await infographics.image(event_id, infographic_id, version))


@player_router.get("/events/{event_id}/podium/players/{player_id}/character")
async def podium_character(
    event_id: str,
    player_id: str,
    service: ScoringServiceDependency,
    characters: CharacterServiceDependency,
    version: ImageVersion,
) -> Response:
    """Public like the podium: only its response gives the image's version."""
    user_id = await service.podium_player(event_id, player_id)
    return character_response(await characters.image(user_id, version))


@admin_router.get("/events/{event_id}/podium", response_model=PodiumResponse)
async def podium_preview(
    event_id: str,
    admin: AdminDependency,
    service: ScoringServiceDependency,
    infographics: InfographicServiceDependency,
) -> PodiumResponse:
    """What visitors see or will see, at any moment past the draft (feature 127)."""
    return await _with_images(await service.podium(event_id, preview=True), infographics)


@admin_router.get("/events/{event_id}/podium/players/{player_id}/character")
async def podium_preview_character(
    event_id: str,
    player_id: str,
    admin: AdminDependency,
    service: ScoringServiceDependency,
    characters: CharacterServiceDependency,
    version: ImageVersion,
) -> Response:
    user_id = await service.podium_player(event_id, player_id, preview=True)
    return character_response(await characters.image(user_id, version))


@player_router.get("/events/{event_id}/team/me", response_model=TeamHomeResponse)
async def own_team_home(
    event_id: str, user: UserDependency, service: ScoringServiceDependency
) -> TeamHomeResponse:
    return await service.own_team_home(event_id, user)


@admin_router.get("/events/{event_id}/teams/{team_id}/score", response_model=TeamScoreResponse)
async def team_score(
    event_id: str, team_id: str, admin: AdminDependency, service: ScoringServiceDependency
) -> TeamScoreResponse:
    return await service.team_score(event_id, team_id)


@admin_router.get(
    "/events/{event_id}/teams/{team_id}/adjustments",
    response_model=list[ProgressAdjustmentResponse],
)
async def team_adjustments(
    event_id: str, team_id: str, admin: AdminDependency, service: ScoringServiceDependency
) -> list[ProgressAdjustmentResponse]:
    return await service.adjustments(event_id, team_id)


@admin_router.post(
    "/events/{event_id}/teams/{team_id}/adjustments",
    response_model=ProgressAdjustmentResponse,
    status_code=201,
)
@audited("submission.progress_added")
async def add_adjustment(
    event_id: str,
    team_id: str,
    payload: ProgressAdjustmentCreate,
    admin: AdminDependency,
    service: ScoringServiceDependency,
) -> ProgressAdjustmentResponse:
    """Feature 114: progress checked outside the site, e.g. raid completions."""
    return await service.add_adjustment(event_id, team_id, payload, admin)


@admin_router.post("/adjustments/{adjustment_id}/remove", response_model=ProgressAdjustmentResponse)
@audited("submission.progress_removed", resource_id="adjustment_id")
async def remove_adjustment(
    adjustment_id: str, admin: AdminDependency, service: ScoringServiceDependency
) -> ProgressAdjustmentResponse:
    return await service.remove_adjustment(adjustment_id, admin)


@admin_router.get("/events/{event_id}/ranking", response_model=RankingResponse)
async def ranking(
    event_id: str, admin: AdminDependency, service: ScoringServiceDependency
) -> RankingResponse:
    return await service.ranking(event_id)


def get_estimate_service(request: Request) -> EstimateService:
    return EstimateService(request.app.state.wom_client)


EstimateServiceDependency = Annotated[EstimateService, Depends(get_estimate_service)]


@admin_router.get("/estimates/ehb-rates", response_model=list[EhbRate])
async def ehb_rates(admin: AdminDependency, service: EstimateServiceDependency) -> list[EhbRate]:
    """WOM ironman EHB kills per hour per boss, with the 80 % suggestion (feature 060)."""
    return await service.ehb_rates()


@admin_router.get("/estimates/ehb-rates/match", response_model=EhbRate)
async def match_ehb_rate(
    name: Annotated[str, Query(min_length=1, max_length=120)],
    admin: AdminDependency,
    service: EstimateServiceDependency,
) -> EhbRate:
    """The WOM boss named like the card, for the editor's "Find on WOM" button."""
    return await service.match(name)


@admin_router.get("/estimates/wiki-rates", response_model=list[WikiDropRate])
async def wiki_drop_rates(
    card: Annotated[str, Query(min_length=1, max_length=120)],
    items: Annotated[list[str], Query(min_length=1, max_length=100)],
    admin: AdminDependency,
    service: EstimateServiceDependency,
) -> list[WikiDropRate]:
    """Each drop's rate as the OSRS Wiki writes it, for the editor's "Import from wiki"."""
    return await service.wiki_rates(card, [item.strip() for item in items if item.strip()])


@admin_router.post("/estimates/preview", response_model=Estimate)
async def preview_estimate(
    payload: EstimatePreview, admin: AdminDependency, service: EstimateServiceDependency
) -> Estimate:
    """Expected kills and hours for the card being edited; changes nothing."""
    return service.preview(payload)
