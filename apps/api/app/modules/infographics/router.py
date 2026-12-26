import re
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Path, Query, Request, UploadFile, status
from fastapi.responses import Response

from app.core.config import settings
from app.modules.audit.decorator import audited
from app.modules.auth.dependencies import AdminDependency
from app.modules.boards.repository import BoardRepository
from app.modules.events.repository import EventRepository
from app.modules.infographics.repository import InfographicRepository
from app.modules.infographics.schemas import (
    EventInfographics,
    ImageOrder,
    SavedTileInfographic,
    Title,
    TitledImage,
    TitleUpdate,
)
from app.modules.infographics.service import InfographicService
from app.modules.profiles.character_routes import character_response as image_response
from app.modules.teams.repository import TeamRepository

# Matched by RequestSafetyMiddleware to allow image-sized bodies on these routes only.
INFOGRAPHIC_UPLOAD_PATH_PATTERN = re.compile(
    r"/admin/events/[^/]+/infographics/(tiles/[^/]+/[^/]+|images)"
)

router = APIRouter(prefix="/admin/events/{event_id}/infographics", tags=["infographics"])


async def get_infographic_service(request: Request) -> InfographicService:
    database = request.app.state.db_client.database
    return InfographicService(
        InfographicRepository(database),
        EventRepository(database),
        TeamRepository(database),
        BoardRepository(database),
        request.app.state.screenshot_storage,
        settings.max_screenshot_bytes,
    )


InfographicServiceDependency = Annotated[InfographicService, Depends(get_infographic_service)]
ImageFile = Annotated[UploadFile, File()]
ImageVersion = Annotated[str, Query(alias="v", max_length=64)]


@router.get("", response_model=EventInfographics)
async def list_infographics(
    event_id: str, admin: AdminDependency, service: InfographicServiceDependency
) -> EventInfographics:
    return await service.listing(event_id)


@router.post("/tiles/{team_id}/{position}", response_model=SavedTileInfographic)
@audited("event.infographic_uploaded")
async def save_tile_infographic(
    event_id: str,
    team_id: str,
    position: Annotated[int, Path(ge=1)],
    admin: AdminDependency,
    service: InfographicServiceDependency,
    image: ImageFile,
) -> SavedTileInfographic:
    """Adds or replaces a team's infographic on a tile (feature 126)."""
    data = await image.read(settings.max_screenshot_bytes + 1)
    return await service.save_tile(event_id, team_id, position, data, admin)


@router.post("/images", response_model=TitledImage, status_code=201)
@audited("event.infographic_uploaded")
async def add_image(
    event_id: str,
    admin: AdminDependency,
    service: InfographicServiceDependency,
    title: Annotated[Title, Form()],
    image: ImageFile,
) -> TitledImage:
    data = await image.read(settings.max_screenshot_bytes + 1)
    return await service.add_image(event_id, title, data, admin)


@router.put("/images/order", response_model=EventInfographics)
@audited("event.infographics_reordered", resource_id="event_id")
async def reorder_images(
    event_id: str,
    payload: ImageOrder,
    admin: AdminDependency,
    service: InfographicServiceDependency,
) -> EventInfographics:
    return await service.reorder(event_id, payload.ids)


@router.patch("/{infographic_id}", response_model=TitledImage)
@audited("event.infographic_renamed")
async def rename_image(
    event_id: str,
    infographic_id: str,
    payload: TitleUpdate,
    admin: AdminDependency,
    service: InfographicServiceDependency,
) -> TitledImage:
    return await service.rename(event_id, infographic_id, payload.title)


@router.delete("/{infographic_id}", status_code=status.HTTP_204_NO_CONTENT)
@audited("event.infographic_removed", resource_id="infographic_id")
async def remove_infographic(
    event_id: str,
    infographic_id: str,
    admin: AdminDependency,
    service: InfographicServiceDependency,
) -> None:
    await service.remove(event_id, infographic_id)


@router.get("/{infographic_id}/image")
async def infographic_image(
    event_id: str,
    infographic_id: str,
    admin: AdminDependency,
    service: InfographicServiceDependency,
    version: ImageVersion,
) -> Response:
    return image_response(await service.image(event_id, infographic_id, version))
