from datetime import datetime
from enum import StrEnum

from pydantic import BaseModel, ConfigDict, Field, computed_field, field_validator, model_validator

from app.modules.boards.shape import DEFAULT_BOARD_SIDE, MAX_BOARD_SIDE, MIN_BOARD_SIDE
from app.modules.scoring.estimates import Estimate
from app.modules.tiles.schemas import (
    AcceptedDrop,
    CardArtwork,
    CardCategory,
    CardDifficulty,
    CardProvenance,
    WikiImage,
    revision_estimate,
)

LINE_BONUS_MAX = 1000
BONUS_CAP_MAX = 1000
DEFAULT_BONUS_CAP = 20
UPDATE_REASON_MAX_LENGTH = 500
# Grid positions plus a bonus row of up to `columns` cards (features 020, 089).
MAX_BOARD_POSITIONS = MAX_BOARD_SIDE**2 + MAX_BOARD_SIDE


class BoardStatus(StrEnum):
    DRAFT = "draft"
    PUBLISHED = "published"


class BonusScoring(StrEnum):
    """How bonus-row cards score (feature 087)."""

    COMPLETION = "completion"  # the card's points once complete (feature 020)
    PER_DROP = "per_drop"  # every drop's weight as points, up to bonus_cap per card


class BoardPositionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    position: int = Field(ge=1, le=MAX_BOARD_POSITIONS)
    card_id: str = Field(min_length=24, max_length=24)
    card_revision: int = Field(ge=1)


class BoardSave(BaseModel):
    model_config = ConfigDict(extra="forbid")

    expected_revision: int = Field(ge=0)
    # Board shape (feature 089); positions are numbered row by row.
    rows: int = Field(default=DEFAULT_BOARD_SIDE, ge=MIN_BOARD_SIDE, le=MAX_BOARD_SIDE)
    columns: int = Field(default=DEFAULT_BOARD_SIDE, ge=MIN_BOARD_SIDE, le=MAX_BOARD_SIDE)
    # Points per completed row/column (features 006/019); required before activation.
    row_bonus: int | None = Field(default=None, ge=0, le=LINE_BONUS_MAX)
    column_bonus: int | None = Field(default=None, ge=0, le=LINE_BONUS_MAX)
    # Bonus cards under the grid (feature 020): positions rows x columns + 1 … + bonus_slots.
    bonus_slots: int = Field(default=0, ge=0, le=MAX_BOARD_SIDE)
    bonus_scoring: BonusScoring = BonusScoring.COMPLETION
    bonus_cap: int = Field(default=DEFAULT_BONUS_CAP, ge=1, le=BONUS_CAP_MAX)
    positions: list[BoardPositionInput] = Field(
        default_factory=list, max_length=MAX_BOARD_POSITIONS
    )

    @model_validator(mode="after")
    def unique_positions_and_cards(self) -> "BoardSave":
        positions = [item.position for item in self.positions]
        cards = [item.card_id for item in self.positions]
        if self.bonus_slots > self.columns:
            raise ValueError("The bonus row can't be longer than a board row")
        if any(position > self.rows * self.columns + self.bonus_slots for position in positions):
            raise ValueError("Board positions must fit the board size")
        if len(set(positions)) != len(positions):
            raise ValueError("Board positions must be unique")
        if len(set(cards)) != len(cards):
            raise ValueError("A card cannot appear more than once on the board")
        return self


class BoardCardSnapshot(BaseModel):
    card_id: str
    slug: str
    card_revision: int
    name: str
    description: str | None
    difficulty: CardDifficulty
    tile_score: float
    completion_requirement: float
    drops: list[AcceptedDrop]
    wiki_image: WikiImage | None
    artwork: CardArtwork | None = None
    fallback_image_accepted: bool
    rule_note: str | None
    rules: str | None = None
    provenance: CardProvenance
    requires_preverification: bool = False
    collects_board_drops: bool = False
    categories: list[CardCategory] = Field(default_factory=list)
    ehb_boss: str | None = None
    kills_per_hour: float | None = None

    @computed_field  # type: ignore[prop-decorator]
    @property
    def estimate(self) -> Estimate:
        """Expected kills and hours for the whole tile (feature 060)."""
        return revision_estimate(self)


def visible_reason(value: str) -> str:
    """Players read the reason of a live fix (036): it must say something."""
    cleaned = " ".join(value.split())
    if not cleaned:
        raise ValueError("Explain the change")
    return cleaned


class BoardPositionUpdate(BaseModel):
    """Fix a square of the live board with a newer revision of its card (feature 036)."""

    model_config = ConfigDict(extra="forbid")

    card_revision: int = Field(ge=1)
    reason: str = Field(min_length=1, max_length=UPDATE_REASON_MAX_LENGTH)

    @field_validator("reason")
    @classmethod
    def visible_reason(cls, value: str) -> str:
        return visible_reason(value)


class BoardCardsUpdate(BaseModel):
    """Update every square to its card's latest revision, with one reason (feature 067)."""

    model_config = ConfigDict(extra="forbid")

    reason: str = Field(min_length=1, max_length=UPDATE_REASON_MAX_LENGTH)

    @field_validator("reason")
    @classmethod
    def visible_reason(cls, value: str) -> str:
        return visible_reason(value)


class PositionUpdateRecord(BaseModel):
    from_revision: int
    to_revision: int
    reason: str
    updated_by_name: str
    updated_at: datetime


class BoardPositionResponse(BaseModel):
    position: int
    row: int
    column: int
    bonus: bool = False
    card: BoardCardSnapshot
    # Changes made while the event was active, oldest first (feature 036).
    updates: list[PositionUpdateRecord] = Field(default_factory=list)


class BoardResponse(BaseModel):
    event_id: str
    status: BoardStatus
    revision: int
    rows: int
    columns: int
    row_bonus: int | None = None
    column_bonus: int | None = None
    bonus_slots: int = 0
    bonus_scoring: BonusScoring = BonusScoring.COMPLETION
    bonus_cap: int = DEFAULT_BONUS_CAP
    complete: bool
    positions: list[BoardPositionResponse]
    created_at: datetime
    updated_at: datetime
    published_at: datetime | None = None
