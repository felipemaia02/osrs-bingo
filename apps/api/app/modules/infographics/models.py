from datetime import datetime
from enum import StrEnum
from typing import NotRequired, TypedDict

from bson import ObjectId


class InfographicKind(StrEnum):
    TILE = "tile"  # one team's result on one tile
    FIXED = "fixed"  # the image of one of the page's own places (feature 127)
    LOGO = "logo"  # a team's logo (feature 132)
    OTHER = "other"  # a titled image: an interesting stat (127)


class FixedSlot(StrEnum):
    """The places of the page that take exactly one image (feature 127)."""

    HONOURABLE = "honourable"
    DRIEST_TEAM = "driest_team"
    DRIEST_INDIVIDUAL = "driest_individual"


class StoredImage(TypedDict):
    key: str
    content_type: str
    version: str


class PlayerGpItemRow(TypedDict):
    """One of a player's drops (feature 131)."""

    name: str
    quantity: int
    amount: int
    icon_url: str | None


class PlayerGpRow(TypedDict):
    """A player's GP as an administrator typed it (feature 130)."""

    name: str
    team_id: ObjectId | None
    amount: int
    # Missing in the lists saved before feature 131.
    player_id: NotRequired[ObjectId | None]
    items: NotRequired[list[PlayerGpItemRow]]


class InfographicDocument(TypedDict):
    """An image uploaded for the end of bingo page (feature 126)."""

    _id: ObjectId
    event_id: ObjectId
    kind: str
    # Tile infographics and logos only.
    team_id: ObjectId | None
    # Tile infographics only.
    position: int | None
    # Fixed images only.
    slot: NotRequired[str]
    # Titled images only.
    title: str | None
    order: int | None
    # The small image of the stat's box; the stats sent before it existed have none.
    card: NotRequired[StoredImage]
    key: str
    content_type: str
    # Changes on every upload, so a replaced image is never read from a cache.
    version: str
    updated_at: datetime
    updated_by: str
