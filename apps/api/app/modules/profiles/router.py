from typing import Annotated

from fastapi import APIRouter, Depends, File, Query, Request, UploadFile
from fastapi.responses import Response

from app.core.config import settings
from app.modules.audit.decorator import audited
from app.modules.auth.dependencies import UserDependency
from app.modules.balance.repository import BossKcSettingsRepository
from app.modules.items.quests import QuestPointService
from app.modules.players.repository import PlayerRepository
from app.modules.profiles.character_routes import (
    CharacterServiceDependency,
    character_response,
)
from app.modules.profiles.repository import ProfileRepository
from app.modules.profiles.schemas import (
    MEMBER_SEARCH_MAX_LENGTH,
    MEMBER_SEARCH_MIN_LENGTH,
    AccountAdd,
    MemberResponse,
    Preferences,
    ProfileResponse,
)
from app.modules.profiles.service import ProfileService
from app.modules.profiles.wikisync import WikiSyncClient

router = APIRouter(prefix="/profile", tags=["profile"])


async def get_profile_service(request: Request) -> ProfileService:
    database = request.app.state.db_client.database
    return ProfileService(
        ProfileRepository(database),
        request.app.state.wom_client,
        WikiSyncClient(),
        QuestPointService(database).points,
        BossKcSettingsRepository(database).excluded,
        PlayerRepository(database).rename_account,
    )


ProfileServiceDependency = Annotated[ProfileService, Depends(get_profile_service)]


@router.get("/me", response_model=ProfileResponse)
async def get_profile(user: UserDependency, service: ProfileServiceDependency) -> ProfileResponse:
    return await service.get(user)


@router.patch("/me/preferences", response_model=ProfileResponse)
@audited("profile.preferences_updated")
async def set_preferences(
    payload: Preferences, user: UserDependency, service: ProfileServiceDependency
) -> ProfileResponse:
    return await service.set_preferences(user, payload)


@router.get("/me/character")
async def own_character(user: UserDependency, characters: CharacterServiceDependency) -> Response:
    return character_response(await characters.image(user.id))


@router.post("/me/character", response_model=ProfileResponse)
@audited("profile.character_uploaded")
async def upload_character(
    user: UserDependency,
    characters: CharacterServiceDependency,
    service: ProfileServiceDependency,
    image: Annotated[UploadFile, File()],
) -> ProfileResponse:
    """Adds or replaces the player's character image (feature 125)."""
    await characters.upload(user.id, await image.read(settings.max_screenshot_bytes + 1))
    return await service.get(user)


@router.delete("/me/character", response_model=ProfileResponse)
@audited("profile.character_removed")
async def remove_character(
    user: UserDependency, characters: CharacterServiceDependency, service: ProfileServiceDependency
) -> ProfileResponse:
    await characters.remove(user.id)
    return await service.get(user)


@router.post("/me/accounts", response_model=ProfileResponse, status_code=201)
@audited("profile.account_added")
async def add_account(
    payload: AccountAdd, user: UserDependency, service: ProfileServiceDependency
) -> ProfileResponse:
    return await service.add_account(user, payload)


@router.delete("/me/accounts/{account_id}", response_model=ProfileResponse)
@audited("profile.account_removed", resource_id="account_id")
async def remove_account(
    account_id: str, user: UserDependency, service: ProfileServiceDependency
) -> ProfileResponse:
    return await service.remove_account(user, account_id)


@router.post("/me/accounts/{account_id}/main", response_model=ProfileResponse)
@audited("profile.main_changed", resource_id="account_id")
async def make_main(
    account_id: str, user: UserDependency, service: ProfileServiceDependency
) -> ProfileResponse:
    return await service.make_main(user, account_id)


@router.post("/me/accounts/{account_id}/rename", response_model=ProfileResponse)
@audited("profile.account_renamed", resource_id="account_id")
async def rename_account(
    account_id: str, payload: AccountAdd, user: UserDependency, service: ProfileServiceDependency
) -> ProfileResponse:
    return await service.rename_account(user, account_id, payload)


@router.post("/me/accounts/{account_id}/refresh", response_model=ProfileResponse)
async def refresh(
    account_id: str, user: UserDependency, service: ProfileServiceDependency
) -> ProfileResponse:
    return await service.refresh(user, account_id)


@router.post("/me/accounts/{account_id}/track", response_model=ProfileResponse)
async def track(
    account_id: str, user: UserDependency, service: ProfileServiceDependency
) -> ProfileResponse:
    return await service.track(user, account_id)


@router.get("/members", response_model=list[MemberResponse])
async def search_members(
    user: UserDependency,
    service: ProfileServiceDependency,
    search: str = Query(min_length=MEMBER_SEARCH_MIN_LENGTH, max_length=MEMBER_SEARCH_MAX_LENGTH),
) -> list[MemberResponse]:
    return await service.members(user, search)
