from typing import Annotated

from fastapi import APIRouter, Depends, File, Path, Query, Request, UploadFile, status
from fastapi.responses import Response

from app.core.config import settings
from app.modules.administration.repository import AdministrationRepository
from app.modules.administration.schemas import DirectoryUser, RoleUpdate, UserDirectory
from app.modules.administration.service import AdministrationService
from app.modules.audit.decorator import audited
from app.modules.auth.dependencies import AdminDependency
from app.modules.profiles.character_routes import (
    CharacterServiceDependency,
    character_response,
)

router = APIRouter(prefix="/admin", tags=["administration"])

UserId = Annotated[str, Path(pattern=r"^[0-9a-fA-F]{24}$")]


async def get_administration_service(request: Request) -> AdministrationService:
    return AdministrationService(AdministrationRepository(request.app.state.db_client.database))


AdministrationServiceDependency = Annotated[
    AdministrationService, Depends(get_administration_service)
]


@router.get("/users", response_model=UserDirectory)
async def directory(
    admin: AdminDependency,
    service: AdministrationServiceDependency,
    search: Annotated[str, Query(max_length=64)] = "",
    offset: Annotated[int, Query(ge=0, le=100000)] = 0,
    limit: Annotated[int, Query(ge=1, le=100)] = 25,
) -> UserDirectory:
    return await service.directory(search.strip(), offset, limit)


@router.get("/administrators", response_model=list[DirectoryUser])
async def administrators(
    admin: AdminDependency, service: AdministrationServiceDependency
) -> list[DirectoryUser]:
    return await service.administrators()


@router.patch("/users/{user_id}/role", response_model=DirectoryUser)
@audited("admin.role_changed", resource_id="user_id")
async def change_role(
    user_id: str,
    payload: RoleUpdate,
    admin: AdminDependency,
    service: AdministrationServiceDependency,
) -> DirectoryUser:
    return await service.change_role(admin, user_id, payload.is_admin)


@router.get("/users/{user_id}/character")
async def user_character(
    user_id: UserId, admin: AdminDependency, characters: CharacterServiceDependency
) -> Response:
    return character_response(await characters.image(user_id))


@router.post("/users/{user_id}/character", response_model=DirectoryUser)
@audited("admin.character_uploaded", resource_id="user_id")
async def upload_user_character(
    user_id: UserId,
    admin: AdminDependency,
    service: AdministrationServiceDependency,
    characters: CharacterServiceDependency,
    image: Annotated[UploadFile, File()],
) -> DirectoryUser:
    """Adds or replaces a player's character image for them (feature 129)."""
    await service.user(user_id)  # An unknown user is refused before anything is stored.
    await characters.upload(user_id, await image.read(settings.max_screenshot_bytes + 1))
    return await service.user(user_id)


@router.delete("/users/{user_id}/character", status_code=status.HTTP_204_NO_CONTENT)
@audited("admin.character_removed", resource_id="user_id")
async def remove_user_character(
    user_id: UserId, admin: AdminDependency, characters: CharacterServiceDependency
) -> None:
    """Takes down an inappropriate character image (feature 125)."""
    await characters.remove(user_id)
