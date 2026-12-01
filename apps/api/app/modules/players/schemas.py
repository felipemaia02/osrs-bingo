from datetime import datetime
from enum import StrEnum
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.modules.profiles.schemas import Activity, ProgressionTier, WikiSyncResponse

OBJECT_ID_PATTERN = r"^[0-9a-fA-F]{24}$"
MAX_TEAMMATES = 3


class RegistrationStatus(StrEnum):
    PENDING = "pending"
    APPROVED = "approved"
    REMOVED = "removed"


class PlayerFields(BaseModel):
    display_name: str = Field(min_length=1, max_length=12)

    @field_validator("display_name", mode="before")
    @classmethod
    def normalize_display_name(cls, value: str) -> str:
        if not isinstance(value, str):
            raise ValueError("Player name must be text")
        normalized = " ".join(value.split())
        if not normalized:
            raise ValueError("Player name must contain visible content")
        return normalized


class BuyInStatus(StrEnum):
    """Extensible on purpose (design decision 4); admins change it in feature 023."""

    PENDING = "pending"
    PAID = "paid"


class ParticipantRole(StrEnum):
    """Per-event team roles (023, 064): both review the other teams' submissions."""

    CAPTAIN = "captain"
    REVIEWER = "reviewer"


class BingoBoss(StrEnum):
    """Bosses an admin marks a player as doing, for the draft (feature 084)."""

    DOOM_OF_MOKHAIOTL = "doom_of_mokhaiotl"
    ALCHEMICAL_HYDRA = "alchemical_hydra"
    MAGGOT_KING = "maggot_king"
    THEATRE_OF_BLOOD = "theatre_of_blood"
    THE_FRACTURED_ARCHIVE = "the_fractured_archive"


class ApprovalRequest(BaseModel):
    """Optional role given at approval (feature 079): only `reviewer` is allowed there."""

    model_config = ConfigDict(extra="forbid")

    role: ParticipantRole | None = None


class ParticipationUpdate(BaseModel):
    """An admin's change to a participant's role and buy-in (feature 023)."""

    model_config = ConfigDict(extra="forbid")

    role: ParticipantRole | None
    buy_in_status: BuyInStatus
    buy_in_admin_id: str | None = Field(default=None, pattern=OBJECT_ID_PATTERN)
    # Feature 084; None keeps the stored list.
    bosses: list[BingoBoss] | None = Field(default=None, max_length=len(BingoBoss))

    @field_validator("bosses")
    @classmethod
    def distinct_bosses(cls, value: list[BingoBoss] | None) -> list[BingoBoss] | None:
        return list(dict.fromkeys(value)) if value is not None else None

    @model_validator(mode="after")
    def paid_needs_admin(self) -> "ParticipationUpdate":
        if self.buy_in_status == BuyInStatus.PAID and self.buy_in_admin_id is None:
            raise ValueError("Choose the administrator who received the buy-in")
        if self.buy_in_status != BuyInStatus.PAID and self.buy_in_admin_id is not None:
            raise ValueError("Only paid buy-ins have a receiving administrator")
        return self


class JoinRequest(BaseModel):
    """A player's request to join a draft event (feature 022)."""

    model_config = ConfigDict(extra="forbid")

    account_id: str = Field(pattern=OBJECT_ID_PATTERN)
    activity: Activity | None = None
    teammate_ids: list[Annotated[str, Field(pattern=OBJECT_ID_PATTERN)]] = Field(
        default_factory=list, max_length=MAX_TEAMMATES
    )
    accept_rules: Literal[True]
    accept_drop_account: Literal[True]
    accept_team: Literal[True]

    @field_validator("teammate_ids")
    @classmethod
    def distinct_teammates(cls, value: list[str]) -> list[str]:
        if len({item.lower() for item in value}) != len(value):
            raise ValueError("Pick each teammate only once")
        return value


class PlayerUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    team_id: str | None


class PlayerResponse(PlayerFields):
    model_config = ConfigDict(from_attributes=True)

    id: str
    discord_username: str | None = None
    # None for registrations made before feature 022 (typed nickname).
    account_id: str | None = None
    activity: Activity | None = None
    buy_in_status: BuyInStatus | None = None
    # Feature 037: requested while the event was active; when the player got their team.
    joined_late: bool = False
    team_assigned_at: datetime | None = None
    status: RegistrationStatus
    event_id: str
    team_id: str | None
    # The player's own role, so the site can show "Review" to captains and reviewers (064).
    role: ParticipantRole | None = None
    # Bosses an admin marked the player as doing (feature 084).
    bosses: list[BingoBoss] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class AccountSnapshot(BaseModel):
    """A linked account's current WOM stats, for the draft preview (feature 024)."""

    id: str
    rsn: str
    is_main: bool
    wom_status: str
    total_level: int | None = None
    combat_level: int | None = None
    combat: dict[str, int] | None = None
    # Every skill level from WOM (feature 032); None until the account is read again.
    skills: dict[str, int] | None = None
    # Kill count per boss (feature 039), for the breakdown; None until read again.
    bosses: dict[str, int] | None = None
    # Quests and diaries from WikiSync (feature 034); None until read again.
    wikisync: WikiSyncResponse | None = None
    ehp: float | None = None
    ehb: float | None = None
    boss_kc: int | None = None


class RosterEntry(PlayerResponse):
    """Admin roster row: the registration plus the player's current profile (feature 023)."""

    # Progression tier (feature 069): effective, WOM suggestion, and whether an admin set it.
    tier: ProgressionTier | None = None
    tier_suggested: ProgressionTier | None = None
    tier_overridden: bool = False

    # None for nickname registrations (before feature 022).
    boss_kc_total: int | None = None
    # Raids KC apart from boss KC (feature 039).
    raids_kc_total: int | None = None
    ehb_total: float | None = None
    # The bingo account alone (feature 081); the totals above add every linked account.
    account_boss_kc: int | None = None
    account_raids_kc: int | None = None
    account_ehb: float | None = None
    alt_count: int | None = None
    timezone: str | None = None
    teammates: list[str] = Field(default_factory=list)
    buy_in_admin_name: str | None = None
    # The account playing the bingo, then every linked account (main first).
    account: AccountSnapshot | None = None
    accounts: list[AccountSnapshot] = Field(default_factory=list)


class PlayerListQuery(BaseModel):
    group: Literal["all", "pending", "unassigned", "assigned"] = "all"
    search: str = Field(default="", max_length=80)
    team_id: str | None = Field(default=None, pattern=r"^[0-9a-fA-F]{24}$")
    offset: int = Field(default=0, ge=0, le=1000000)
    limit: int = Field(default=25, ge=1, le=100)


class PlayerCounts(BaseModel):
    pending: int = 0
    unassigned: int = 0
    assigned: int = 0


class BotRosterEntry(BaseModel):
    """One approved player as the bot sees it (048 revision 2): no admin-only data."""

    discord_id: str
    discord_username: str
    rsn: str
    team_id: str | None
    team_name: str | None
    role: ParticipantRole | None


class BotRosterResponse(BaseModel):
    items: list[BotRosterEntry]


class PlayerListResponse(BaseModel):
    items: list[RosterEntry]
    total: int
    offset: int
    limit: int
    counts: PlayerCounts


MAX_SELECTION = 25


class PlayerSelection(BaseModel):
    """Registrations chosen on one roster page (at most one page of 25)."""

    model_config = ConfigDict(extra="forbid")

    player_ids: list[Annotated[str, Field(pattern=OBJECT_ID_PATTERN)]] = Field(
        min_length=1, max_length=MAX_SELECTION
    )

    @field_validator("player_ids")
    @classmethod
    def unique_ids(cls, value: list[str]) -> list[str]:
        if len({player_id.lower() for player_id in value}) != len(value):
            raise ValueError("Each registration can be selected only once")
        return value


class TeamAssignmentSelection(PlayerSelection):
    """Several approved players assigned to one team at once (feature 038)."""

    team_id: str = Field(pattern=OBJECT_ID_PATTERN)


MAX_DRAFT_ASSIGNMENTS = 500


class DraftAssignment(BaseModel):
    """One change from the draft board (feature 076): applied only while the player is still
    on `from_team_id`, so picks made elsewhere meanwhile are skipped, not overwritten."""

    model_config = ConfigDict(extra="forbid")

    player_id: str = Field(pattern=OBJECT_ID_PATTERN)
    from_team_id: str | None = Field(pattern=OBJECT_ID_PATTERN)
    team_id: str | None = Field(pattern=OBJECT_ID_PATTERN)


class DraftSave(BaseModel):
    model_config = ConfigDict(extra="forbid")

    assignments: list[DraftAssignment] = Field(min_length=1, max_length=MAX_DRAFT_ASSIGNMENTS)

    @field_validator("assignments")
    @classmethod
    def one_change_per_player(cls, value: list[DraftAssignment]) -> list[DraftAssignment]:
        if len({item.player_id for item in value}) != len(value):
            raise ValueError("Each player can appear only once")
        return value


class DraftSaveResult(BaseModel):
    changed: int
    # Players whose registration changed meanwhile; the board puts them back.
    skipped: list[str]


class SelectionResult(BaseModel):
    changed: int
    skipped: int


class ApprovalResponse(BaseModel):
    approved_count: int
