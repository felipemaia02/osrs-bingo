import re
from typing import Annotated

from pydantic import BaseModel, Field, StringConstraints, field_validator

from app.modules.infographics.models import FixedSlot
from app.modules.profiles.schemas import ProgressionTier

TITLE_MAX_LENGTH = 80
MAX_OTHER_IMAGES = 30
# Far above any bingo, and still exact as a JavaScript number.
MAX_GP = 10**15
MAX_TEAMS = 100
MAX_GP_PLAYERS = 500
PLAYER_NAME_MAX_LENGTH = 30
MAX_GP_ITEMS = 50
ITEM_NAME_MAX_LENGTH = 60
MAX_ITEM_QUANTITY = 10**6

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
    """Honourable drops or driest moments: one image each (feature 127)."""

    id: str
    slot: FixedSlot
    version: str


class TeamLogo(BaseModel):
    id: str
    team_id: str
    version: str


class SavedTeamLogo(TeamLogo):
    # Names the team in the audit log.
    team_name: str


class TeamGp(BaseModel):
    team_id: str
    amount: int


class GpUpdate(BaseModel):
    """Team id -> its total GP; None takes it off the page (feature 127)."""

    amounts: dict[str, Annotated[int, Field(ge=0, le=MAX_GP)] | None] = Field(max_length=MAX_TEAMS)


class PlayerGpItemEntry(BaseModel):
    name: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=ITEM_NAME_MAX_LENGTH)
    ]
    quantity: int = Field(default=1, ge=1, le=MAX_ITEM_QUANTITY)
    # What the administrator typed, not multiplied by the quantity.
    amount: int = Field(ge=0, le=MAX_GP)


class PlayerGpEntry(BaseModel):
    name: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=PLAYER_NAME_MAX_LENGTH),
    ]
    # None for a name that isn't in the event.
    team_id: str | None
    player_id: str | None = None
    amount: int = Field(ge=0, le=MAX_GP)
    items: list[PlayerGpItemEntry] = Field(default=[], max_length=MAX_GP_ITEMS)


class PlayerGpUpdate(BaseModel):
    """The whole list, which replaces the current one (feature 130)."""

    players: list[PlayerGpEntry] = Field(max_length=MAX_GP_PLAYERS)

    @field_validator("players")
    @classmethod
    def names_do_not_repeat(cls, players: list[PlayerGpEntry]) -> list[PlayerGpEntry]:
        names = {re.sub(r"[\s_-]+", " ", player.name).casefold() for player in players}
        if len(names) != len(players):
            raise ValueError("A player is repeated")
        return players


class PlayerGpItem(BaseModel):
    name: str
    quantity: int
    amount: int
    # None when the item isn't in the site's item list.
    icon_url: str | None


class PlayerGp(BaseModel):
    """A player of any team: the only place where teams out of the podium are public (130)."""

    name: str
    team_name: str | None
    team_color: str | None
    amount: int
    # What the character's address needs (feature 131); None for a name out of the event.
    player_id: str | None = None
    character_version: str | None = None
    tier: ProgressionTier | None = None
    # Highest value first.
    items: list[PlayerGpItem] = []


class EventInfographics(BaseModel):
    tiles: list[TileInfographic]
    fixed: list[FixedImage] = []
    images: list[TitledImage]
    # Highest first; only teams with an amount.
    gp_made: list[TeamGp] = []
    # Highest first (feature 130).
    gp_players: list[PlayerGp] = []
    logos: list[TeamLogo] = []


class ImageOrder(BaseModel):
    ids: list[str] = Field(max_length=MAX_OTHER_IMAGES)
