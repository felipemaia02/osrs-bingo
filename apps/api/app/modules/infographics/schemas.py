from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

from app.modules.infographics.models import FixedSlot

TITLE_MAX_LENGTH = 80
MAX_OTHER_IMAGES = 30
# Far above any bingo, and still exact as a JavaScript number.
MAX_GP = 10**15
MAX_TEAMS = 100

Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=TITLE_MAX_LENGTH)
]


class TileInfographic(BaseModel):
    id: str
    team_id: str
    position: int
    version: str


class SavedTileInfographic(TileInfographic):
    # Names the tile in the audit log.
    card_name: str


class TitledImage(BaseModel):
    """An interesting stat (feature 127)."""

    id: str
    title: str
    version: str
    # The box's own image, at the same address; None shows the infographic itself.
    card_version: str | None = None


class FixedImage(BaseModel):
    """GP made, honourable drops or driest moments: one image each (feature 127)."""

    id: str
    slot: FixedSlot
    version: str


class TeamGp(BaseModel):
    team_id: str
    amount: int


class GpUpdate(BaseModel):
    """Team id -> its total GP; None takes it off the page (feature 127)."""

    amounts: dict[str, Annotated[int, Field(ge=0, le=MAX_GP)] | None] = Field(max_length=MAX_TEAMS)


class EventInfographics(BaseModel):
    tiles: list[TileInfographic]
    fixed: list[FixedImage] = []
    images: list[TitledImage]
    # Highest first; only teams with an amount.
    gp_made: list[TeamGp] = []


class ImageOrder(BaseModel):
    ids: list[str] = Field(max_length=MAX_OTHER_IMAGES)
