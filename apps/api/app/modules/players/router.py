from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status

from app.core.exceptions import AppException
from app.modules.administration.repository import AdministrationRepository
from app.modules.audit.decorator import audited
from app.modules.auth.dependencies import AdminDependency, UserDependency
from app.modules.bots.dependencies import BotCallerDependency
from app.modules.events.repository import EventRepository
from app.modules.players.repository import PlayerRepository
from app.modules.players.schemas import (
    ApprovalRequest,
    ApprovalResponse,
    BotRosterResponse,
    DraftSave,
    DraftSaveResult,
    JoinRequest,
    ParticipationUpdate,
    PlayerListQuery,
    PlayerListResponse,
    PlayerResponse,
    PlayerSelection,
    PlayerUpdate,
    SelectionResult,
    TeamAssignmentSelection,
)
from app.modules.players.service import PlayerService
from app.modules.profiles.repository import ProfileRepository
from app.modules.profiles.schemas import TierInfo, TierOverrideRequest
from app.modules.teams.repository import TeamRepository

router = APIRouter(prefix="/events/{event_id}/players", tags=["players"])
bot_roster_router = APIRouter(prefix="/events/{event_id}/roster", tags=["players"])


async def get_player_service(request: Request) -> PlayerService:
    database = request.app.state.db_client.database
    return PlayerService(
        PlayerRepository(database),
        TeamRepository(database),
        EventRepository(database),
        ProfileRepository(database),
        AdministrationRepository(database),
    )


PlayerServiceDependency = Annotated[PlayerService, Depends(get_player_service)]


@router.post("", response_model=PlayerResponse, status_code=status.HTTP_201_CREATED)
@audited("registration.requested")
async def create_player(
    event_id: str, payload: JoinRequest, user: UserDependency, service: PlayerServiceDependency
) -> PlayerResponse:
    return await service.create(event_id, payload, user.id)


@router.get("/me", response_model=PlayerResponse | None)
async def own_registration(
    event_id: str, user: UserDependency, service: PlayerServiceDependency
) -> PlayerResponse | None:
    return await service.own_registration(event_id, user.id)


@router.get("", response_model=PlayerListResponse)
async def list_players(
    event_id: str,
    admin: AdminDependency,
    service: PlayerServiceDependency,
    query: Annotated[PlayerListQuery, Query()],
) -> PlayerListResponse:
    return await service.list(event_id, query)


@router.post("/approve-all", response_model=ApprovalResponse)
@audited("registration.approved_all")
async def approve_all(
    event_id: str, admin: AdminDependency, service: PlayerServiceDependency
) -> ApprovalResponse:
    return ApprovalResponse(approved_count=await service.approve_all(event_id))


@router.post("/approve-selected", response_model=SelectionResult)
@audited("registration.approved_selected")
async def approve_selected(
    event_id: str,
    payload: PlayerSelection,
    admin: AdminDependency,
    service: PlayerServiceDependency,
) -> SelectionResult:
    return await service.approve_selected(event_id, payload.player_ids)


@router.post("/assign-selected", response_model=SelectionResult)
@audited("registration.assigned_selected")
async def assign_selected(
    event_id: str,
    payload: TeamAssignmentSelection,
    admin: AdminDependency,
    service: PlayerServiceDependency,
) -> SelectionResult:
    """Assign several approved players to one team (feature 038)."""
    return await service.assign_selected(event_id, payload.player_ids, payload.team_id)


@router.post("/draft", response_model=DraftSaveResult)
@audited("team.draft_saved")
async def save_draft(
    event_id: str, payload: DraftSave, admin: AdminDependency, service: PlayerServiceDependency
) -> DraftSaveResult:
    """Saves the draft board's picks at once (feature 076)."""
    return await service.save_draft(event_id, payload)


@router.post("/remove-selected", response_model=SelectionResult)
@audited("registration.removed_selected")
async def remove_selected(
    event_id: str,
    payload: PlayerSelection,
    admin: AdminDependency,
    service: PlayerServiceDependency,
) -> SelectionResult:
    return await service.remove_selected(event_id, payload.player_ids)


@router.post("/{player_id}/approve", response_model=PlayerResponse)
@audited("registration.approved", resource_id="player_id")
async def approve_player(
    event_id: str,
    player_id: str,
    admin: AdminDependency,
    service: PlayerServiceDependency,
    payload: ApprovalRequest | None = None,
) -> PlayerResponse:
    return await service.approve(event_id, player_id, payload.role if payload else None)


@router.patch("/{player_id}", response_model=PlayerResponse)
@audited("registration.team_set", resource_id="player_id")
async def update_player(
    event_id: str,
    player_id: str,
    payload: PlayerUpdate,
    admin: AdminDependency,
    service: PlayerServiceDependency,
) -> PlayerResponse:
    return await service.update(event_id, player_id, payload)


@router.patch("/{player_id}/participation", response_model=PlayerResponse)
@audited("registration.participation_set", resource_id="player_id")
async def update_participation(
    event_id: str,
    player_id: str,
    payload: ParticipationUpdate,
    admin: AdminDependency,
    service: PlayerServiceDependency,
) -> PlayerResponse:
    return await service.update_participation(event_id, player_id, payload)


@router.put("/{player_id}/tier", response_model=TierInfo)
@audited("profile.tier_overridden", resource_id="player_id")
async def set_tier(
    event_id: str,
    player_id: str,
    payload: TierOverrideRequest,
    admin: AdminDependency,
    service: PlayerServiceDependency,
) -> TierInfo:
    """Feature 069: the admin's tier; `null` goes back to the WOM suggestion."""
    return await service.set_tier(event_id, player_id, payload, admin.id)


@router.delete("/{player_id}", response_model=PlayerResponse)
@audited("registration.removed", resource_id="player_id")
async def remove_player(
    event_id: str, player_id: str, admin: AdminDependency, service: PlayerServiceDependency
) -> PlayerResponse:
    return await service.remove(event_id, player_id)


@bot_roster_router.get("", response_model=BotRosterResponse)
async def bot_roster(
    event_id: str, bot: BotCallerDependency, service: PlayerServiceDependency
) -> BotRosterResponse:
    """Bot keys holding `rosters:read` only (bot_gate checks the scope); never website users."""
    if bot is None:
        raise AppException(403, "Bot key required")
    return await service.bot_roster(event_id)
