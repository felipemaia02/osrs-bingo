from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints

TITLE_MAX_LENGTH = 80
MAX_OTHER_IMAGES = 30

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
    """GP, top scorers and similar: not about one tile."""

    id: str
    title: str
    version: str


class EventInfographics(BaseModel):
    tiles: list[TileInfographic]
    images: list[TitledImage]


class TitleUpdate(BaseModel):
    title: Title


class ImageOrder(BaseModel):
    ids: list[str] = Field(max_length=MAX_OTHER_IMAGES)
