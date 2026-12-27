from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.boards.schemas import BonusScoring
from app.modules.events.schemas import EventStatus
from app.modules.infographics.schemas import (
    FixedImage,
    PlayerGp,
    TeamGp,
    TeamLogo,
    TileInfographic,
    TitledImage,
)
from app.modules.players.schemas import ParticipantRole
from app.modules.profiles.schemas import Activity, ProgressionTier
from app.modules.scoring.estimates import Estimate


class DropProgressResponse(BaseModel):
    drop_key: str
    drop_name: str
    count: int
    progress: float


class TileProgressResponse(BaseModel):
    position: int
    row: int
    column: int
    bonus: bool
    progress: float
    requirement: float
    complete: bool
    points: float
    # Kills and hours still expected for the team (060); None once complete.
    remaining_estimate: Estimate | None = None
    drops: list[DropProgressResponse]


class LineProgressResponse(BaseModel):
    axis: Literal["row", "column"]
    line: int
    completed: int
    total: int
    bonus: int | None


class TeamScoreResponse(BaseModel):
    event_id: str
    team_id: str
    team_name: str
    team_color: str | None
    total: float
    tile_points: float
    completed_tiles: int
    tile_count: int
    # Board shape (feature 089): a row has `columns` tiles, a column `rows`.
    rows: int
    columns: int
    bonus_points: float
    completed_bonus: int
    bonus_count: int
    completed_rows: list[int]
    completed_columns: list[int]
    row_points: float
    column_points: float
    row_bonus: int | None
    column_bonus: int | None
    # Feature 087: "per_drop" bonus tiles show progress as points out of their cap.
    bonus_scoring: BonusScoring = BonusScoring.COMPLETION
    tiles: list[TileProgressResponse]
    # Feature 070: the most the board can give, and the rows/columns closest to their bonus.
    max_total: float = 0
    closest_lines: list[LineProgressResponse] = []
    calculated_at: datetime


class RankingTeam(BaseModel):
    position: int
    tied: bool
    team_id: str
    team_name: str
    team_color: str | None
    member_count: int
    total: float
    tile_points: float
    completed_tiles: int
    completed_rows: int
    row_points: float
    completed_columns: int
    column_points: float
    bonus_points: float
    completed_bonus: int
    # Submissions of this team waiting for review (feature 077).
    pending_submissions: int = 0


class PodiumDrop(BaseModel):
    """Accepted drops of one player that counted on a tile (feature 125)."""

    # None on manual progress (114): it has no drop, and its reason stays private.
    name: str | None
    player: str | None
    quantity: int
    progress: float
    manual: bool = False


class PodiumTile(BaseModel):
    """A podium team's result on one tile; per-drop bonus tiles give points out of the cap."""

    position: int
    complete: bool
    progress: float
    requirement: float
    drops: list[PodiumDrop]


class PodiumTeam(BaseModel):
    """One of the top 3 teams of a finished event (feature 071)."""

    position: int
    tied: bool
    team_id: str
    team_name: str
    team_color: str | None
    total: float
    completed_tiles: int
    # Completed rows plus columns, "bingos" (feature 125).
    completed_lines: int
    members: list[str]
    captain: str | None
    captain_id: str | None
    # The captain's character image; None without one.
    character_version: str | None
    tiles: list[PodiumTile]


class PodiumContributor(BaseModel):
    """A podium team's player with their individual contribution (feature 127)."""

    player_id: str
    display_name: str
    team_id: str
    contribution: float
    # Fraction of what the whole team's players contributed, from 0 to 1.
    team_share: float
    tier: ProgressionTier | None
    character_version: str | None


class PodiumResponse(BaseModel):
    """Public for 7 days after the event finishes (071 BR-001): the top 3 only."""

    event_id: str
    event_name: str
    start_at: datetime
    end_at: datetime
    # None only in an administrator's preview of an event still running (127).
    finished_at: datetime | None
    # False while submissions still wait for review (071 FR-004).
    final: bool
    teams: list[PodiumTeam]
    # Best first (feature 127).
    contributors: list[PodiumContributor]
    # Uploaded images (features 126, 127); empty when there are none.
    infographics: list[TileInfographic] = []
    fixed: list[FixedImage] = []
    images: list[TitledImage] = []
    gp_made: list[TeamGp] = []
    # Players of every team, not only the podium ones (feature 130).
    gp_players: list[PlayerGp] = []
    logos: list[TeamLogo] = []


class PlayerContribution(BaseModel):
    player_id: str
    display_name: str
    team_id: str | None
    contribution: float


class RankingResponse(BaseModel):
    event_id: str
    event_name: str
    event_status: EventStatus
    rows: int
    columns: int
    tile_count: int
    bonus_count: int
    row_bonus: int | None
    column_bonus: int | None
    teams: list[RankingTeam]
    players: list[PlayerContribution]
    calculated_at: datetime


class TeamMember(BaseModel):
    """A member of the viewer's own team with their points in it (feature 050)."""

    player_id: str
    display_name: str
    discord_username: str | None
    role: ParticipantRole | None
    timezone: str | None
    activity: Activity | None
    position: int
    tied: bool
    points: float
    drop_count: int


class TeamDrop(BaseModel):
    """One of the team's newest accepted drops and the points it gave its player."""

    submission_id: str
    player_name: str
    card_name: str
    drop_name: str | None
    quantity: int
    points: float
    accepted_at: datetime


class TeamHomeResponse(BaseModel):
    """The viewer's own team page (feature 050): never another team's data."""

    event_id: str
    team_id: str
    team_name: str
    team_color: str | None
    emblem_url: str | None
    members: list[TeamMember]
    recent_drops: list[TeamDrop]


ADJUSTMENT_REASON_MAX_LENGTH = 200
ADJUSTMENT_PROGRESS_MAX = 100_000


class ProgressAdjustmentCreate(BaseModel):
    """Progress an admin adds to a team's tile by hand (feature 114)."""

    model_config = ConfigDict(extra="forbid")

    position: int = Field(ge=1)
    progress: float = Field(gt=0, le=ADJUSTMENT_PROGRESS_MAX)
    # Credited for individual contribution; None credits nobody.
    player_id: str | None = None
    reason: str = Field(min_length=1, max_length=ADJUSTMENT_REASON_MAX_LENGTH)

    @field_validator("reason")
    @classmethod
    def reason_says_something(cls, value: str) -> str:
        cleaned = " ".join(value.split())
        if not cleaned:
            raise ValueError("Say why the progress is added")
        return cleaned


class ProgressAdjustmentResponse(BaseModel):
    id: str
    team_id: str
    position: int
    card_name: str
    progress: float
    player_id: str | None
    player_name: str | None
    reason: str
    created_by_name: str
    created_at: datetime
