from datetime import datetime
from enum import StrEnum
from typing import TypedDict

from bson import ObjectId


class InfographicKind(StrEnum):
    TILE = "tile"  # one team's result on one tile
    OTHER = "other"  # a titled image shown below the board


class InfographicDocument(TypedDict):
    """An image uploaded for the end of bingo page (feature 126)."""

    _id: ObjectId
    event_id: ObjectId
    kind: str
    # Tile infographics only.
    team_id: ObjectId | None
    position: int | None
    # Other images only.
    title: str | None
    order: int | None
    key: str
    content_type: str
    # Changes on every upload, so a replaced image is never read from a cache.
    version: str
    updated_at: datetime
    updated_by: str
