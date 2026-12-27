import re
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, Path, Query, Request, UploadFile, status
from fastapi.responses import Response

from app.core.config import settings
from app.modules.audit.decorator import audited
from app.modules.auth.dependencies import AdminDependency
from app.modules.boards.repository import BoardRepository
from app.modules.events.repository import EventRepository
from app.modules.infographics.models import FixedSlot
from app.modules.infographics.repository import InfographicRepository
from app.modules.infographics.schemas import (
    EventInfographics,
    FixedImage,
    GpUpdate,
    ImageOrder,
    PlayerGpUpdate,
    SavedTeamLogo,
    SavedTileInfographic,
    Title,
    TitledImage,
)
from app.modules.infographics.service import InfographicService
from app.modules.items.repository import ItemRepository
from app.modules.players.repository import PlayerRepository
from app.modules.profiles.character_routes import character_response as image_response
from app.modules.profiles.repository import ProfileRepository
from app.modules.teams.repository import TeamRepository

# Matched by RequestSafetyMiddleware to allow image-sized bodies on these routes only.
INFOGRAPHIC_UPLOAD_PATH_PATTERN = re.compile(
    r"/admin/events/[^/]+/infographics/(tiles/[^/]+/[^/]+|fixed/[^/]+|logos/[^/]+)"
)
PLAYER_GP_PATH_PATTERN = re.compile(r"/admin/events/[^/]+/infographics/gp/players")
# The longest list: 500 players with 50 items each.
MAX_PLAYER_GP_BYTES = 4 * 1024 * 1024
STAT_UPLOAD_PATH_PATTERN = re.compile(r"/admin/events/[^/]+/infographics/images(/[^/]+)?")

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
        PlayerRepository(database),
        ProfileRepository(database),
        ItemRepository(database),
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


@router.put("/gp", response_model=EventInfographics)
@audited("event.gp_updated", resource_id="event_id")
async def set_gp_made(
    event_id: str,
    payload: GpUpdate,
    admin: AdminDependency,
    service: InfographicServiceDependency,
) -> EventInfographics:
    """The GP each team made, typed by an administrator (feature 127)."""
    return await service.set_gp_made(event_id, payload.amounts)


@router.put("/gp/players", response_model=EventInfographics)
@audited("event.player_gp_updated", resource_id="event_id")
async def set_gp_players(
    event_id: str,
    payload: PlayerGpUpdate,
    admin: AdminDependency,
    service: InfographicServiceDependency,
) -> EventInfographics:
    """The GP each player made, pasted by an administrator (feature 130)."""
    return await service.set_gp_players(event_id, payload.players)


@router.post("/fixed/{slot}", response_model=FixedImage)
@audited("event.infographic_uploaded")
async def save_fixed_image(
    event_id: str,
    slot: FixedSlot,
    admin: AdminDependency,
    service: InfographicServiceDependency,
    image: ImageFile,
) -> FixedImage:
    """Adds or replaces the only image of a place of the page (feature 127)."""
    data = await image.read(settings.max_screenshot_bytes + 1)
    return await service.save_fixed(event_id, slot, data, admin)


@router.post("/logos/{team_id}", response_model=SavedTeamLogo)
@audited("event.infographic_uploaded")
async def save_team_logo(
    event_id: str,
    team_id: str,
    admin: AdminDependency,
    service: InfographicServiceDependency,
    image: ImageFile,
) -> SavedTeamLogo:
    """Adds or replaces a team's logo (feature 132)."""
    data = await image.read(settings.max_screenshot_bytes + 1)
    return await service.save_logo(event_id, team_id, data, admin)


@router.post("/images", response_model=TitledImage, status_code=201)
@audited("event.infographic_uploaded")
async def add_stat(
    event_id: str,
    admin: AdminDependency,
    service: InfographicServiceDependency,
    title: Annotated[Title, Form()],
    image: ImageFile,
    card: ImageFile,
) -> TitledImage:
    """An interesting stat: the infographic and the image of its box (feature 127)."""
    data = await image.read(settings.max_screenshot_bytes + 1)
    card_data = await card.read(settings.max_screenshot_bytes + 1)
    return await service.add_stat(event_id, title, data, card_data, admin)


@router.put("/images/order", response_model=EventInfographics)
@audited("event.infographics_reordered", resource_id="event_id")
async def reorder_images(
    event_id: str,
    payload: ImageOrder,
    admin: AdminDependency,
    service: InfographicServiceDependency,
) -> EventInfographics:
    return await service.reorder(event_id, payload.ids)


# Declared after `/images/order`, which it would otherwise answer.
@router.put("/images/{infographic_id}", response_model=TitledImage)
@audited("event.infographic_updated")
async def update_stat(
    event_id: str,
    infographic_id: str,
    admin: AdminDependency,
    service: InfographicServiceDependency,
    title: Annotated[Title, Form()],
    image: Annotated[UploadFile | None, File()] = None,
    card: Annotated[UploadFile | None, File()] = None,
) -> TitledImage:
    """A new title and, when sent, a new infographic or box image."""
    data = await image.read(settings.max_screenshot_bytes + 1) if image else None
    card_data = await card.read(settings.max_screenshot_bytes + 1) if card else None
    return await service.update_stat(event_id, infographic_id, title, data, card_data, admin)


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
