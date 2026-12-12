from datetime import datetime
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

NOTE_MAX_LENGTH = 280
# Why a submission waits on hold (feature 119), e.g. "waiting for the gold ring ruling".
HOLD_NOTE_MAX_LENGTH = 500
QUERY_MAX_LENGTH = 60


class SubmissionKind(StrEnum):
    DROP = "drop"
    PREVERIFICATION = "preverification"


class SubmissionStatus(StrEnum):
    PENDING = "pending"
    ACCEPTED = "accepted"
    REJECTED = "rejected"


class DuplicateReason(StrEnum):
    """Why two drop submissions look like the same drop (feature 099)."""

    SAME_SCREENSHOT = "same_screenshot"
    SAME_ITEM = "same_item"
    # The same image on the tile more than 30 minutes earlier: worth a look (106).
    SCREENSHOT_SENT_BEFORE = "screenshot_sent_before"


class RejectionReason(StrEnum):
    UNREADABLE_SCREENSHOT = "unreadable_screenshot"
    ITEM_MISMATCH = "item_mismatch"
    OUTSIDE_EVENT_PERIOD = "outside_event_period"
    # Feature 035: the same drop was already sent (manually or by DropTracker).
    DUPLICATE = "duplicate"
    OTHER = "other"


class SubmissionReject(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: RejectionReason
    note: str | None = Field(default=None, max_length=NOTE_MAX_LENGTH)

    @model_validator(mode="after")
    def other_needs_note(self) -> "SubmissionReject":
        self.note = " ".join(self.note.split()) if self.note else None
        if self.reason == RejectionReason.OTHER and not self.note:
            raise ValueError("Describe the reason when choosing Other")
        return self


class ProofPlatform(StrEnum):
    """Where the player got the drop (feature 120)."""

    DESKTOP = "desktop"
    MOBILE = "mobile"


class DropProof(StrEnum):
    """What the screenshot shows to prove the drop (feature 120)."""

    GAME_MESSAGE = "game_message"
    CLAN_BROADCAST = "clan_broadcast"
    COLLECTION_LOG = "collection_log"
    LOOT_TRACKER_PER_KILL = "loot_tracker_per_kill"
    NONE = "none"


class BingoProof(StrEnum):
    """What the screenshot shows to prove it happened during the bingo (feature 120)."""

    CHARACTER_SUMMARY = "character_summary"
    XP_TRACKER = "xp_tracker"
    # The plugin only exists on RuneLite.
    WOM_PLUGIN = "wom_plugin"


class ProofChecklist(BaseModel):
    """The player's answers to "Check your screenshot" on a manual drop (feature 120)."""

    model_config = ConfigDict(extra="forbid")

    platform: ProofPlatform
    drop_proof: list[DropProof] = Field(min_length=1, max_length=len(DropProof))
    bingo_proof: list[BingoProof] = Field(min_length=1, max_length=len(BingoProof))

    @field_validator("drop_proof", "bingo_proof")
    @classmethod
    def unique_answers(cls, answers: list[StrEnum]) -> list[StrEnum]:
        return list(dict.fromkeys(answers))

    @model_validator(mode="after")
    def consistent_answers(self) -> "ProofChecklist":
        if DropProof.NONE in self.drop_proof and len(self.drop_proof) > 1:
            raise ValueError("'None of these' can't go with another drop proof")
        if self.platform == ProofPlatform.MOBILE and BingoProof.WOM_PLUGIN in self.bingo_proof:
            raise ValueError("The Wise Old Man plugin is RuneLite only")
        return self

    @property
    def without_drop_message(self) -> bool:
        return DropProof.NONE in self.drop_proof


class SubmissionHold(BaseModel):
    """Puts a submission on hold instead of deciding it now (feature 119)."""

    model_config = ConfigDict(extra="forbid")

    note: str | None = Field(default=None, max_length=HOLD_NOTE_MAX_LENGTH)

    @field_validator("note")
    @classmethod
    def clean_note(cls, value: str | None) -> str | None:
        cleaned = " ".join((value or "").split())
        return cleaned or None


class SubmissionSource(StrEnum):
    MANUAL = "manual"
    DROPTRACKER = "droptracker"
    BOT = "bot"


class SubmissionResponse(BaseModel):
    id: str
    event_id: str
    kind: SubmissionKind
    status: SubmissionStatus
    position: int
    row: int
    column: int
    card_id: str
    card_revision: int
    card_name: str
    drop_key: str | None
    drop_name: str | None
    progress_weight: float | None
    quantity: int
    note: str | None
    # The card's pre-verification instructions, for pre-verification submissions.
    preverification_note: str | None = None
    submitted_at: datetime
    reviewed_at: datetime | None
    reviewer_name: str | None
    rejection_reason: RejectionReason | None
    rejection_note: str | None
    source: SubmissionSource = SubmissionSource.MANUAL
    has_screenshot: bool = True
    # Images sent with the submission (feature 093); 0 when it has none.
    screenshot_count: int = 1
    # A DropTracker drop whose screenshot the player sent afterwards (057).
    screenshot_from_player: bool = False
    # Set when an admin reverted an accepted submission (feature 035).
    reverted_at: datetime | None = None
    # A manual (or bot) drop DropTracker also sent: when DropTracker saw it (feature 102).
    droptracker_confirmed_at: datetime | None = None
    droptracker_image_url: str | None = None
    # The player's "Check your screenshot" answers (feature 120); None for older, bot,
    # DropTracker and pre-verification submissions.
    proof_checklist: ProofChecklist | None = None
    # A pending submission a reviewer put on hold (feature 119): who, when and why.
    held_at: datetime | None = None
    held_by_name: str | None = None
    hold_note: str | None = None


class SubmissionCounts(BaseModel):
    all: int = 0
    pending: int = 0
    accepted: int = 0
    rejected: int = 0


class OwnSubmissionsResponse(BaseModel):
    items: list[SubmissionResponse]
    counts: SubmissionCounts


class DuplicateRef(BaseModel):
    """The other submission of a likely duplicate pair, for the reviewer to compare (099)."""

    id: str
    reason: DuplicateReason
    player_name: str
    drop_name: str | None
    status: SubmissionStatus
    source: SubmissionSource
    submitted_at: datetime
    screenshot_count: int


class OtherTileRef(BaseModel):
    """The same DropTracker drop queued on another card (feature 104): each tile counts it on
    its own, so it is not a duplicate."""

    id: str
    position: int
    card_name: str
    status: SubmissionStatus


class SubmissionAccept(BaseModel):
    """Optional on accept: the tile a DropTracker drop that fit several counts on (110)."""

    model_config = ConfigDict(extra="forbid")

    position: int | None = None


class TileOptionRef(BaseModel):
    """A main-board tile a DropTracker drop fits (feature 110), as the reviewer picks it."""

    position: int
    row: int
    column: int
    card_name: str
    drop_name: str
    progress_weight: float
    requires_preverification: bool
    preverification_status: SubmissionStatus | None


class ReviewItem(SubmissionResponse):
    player_id: str
    player_name: str
    team_id: str
    team_name: str | None
    team_color: str | None
    requires_preverification: bool
    # For drops of cards that require it: the player's pre-verification state.
    preverification_status: SubmissionStatus | None
    within_event: bool
    # The reviewing admin sent this submission: someone else reviews it (054).
    own_submission: bool = False
    # The card on this square was fixed during the event and no longer has this item (036).
    drop_removed: bool = False
    # Pending/accepted submissions that look like the same drop, named with why (035, 099).
    duplicates: list[DuplicateRef] = Field(default_factory=list)
    # The same DropTracker drop on other tiles (104).
    also_on: list[OtherTileRef] = Field(default_factory=list)
    # A DropTracker drop that fits several main-board tiles: the reviewer picks one (110).
    tile_options: list[TileOptionRef] = Field(default_factory=list)


class ReviewCounts(BaseModel):
    pending: int = 0
    pending_preverification: int = 0
    pending_drop: int = 0
    # Pending submissions on hold (feature 119); not part of the counts above.
    on_hold: int = 0


class ReviewQueueQuery(BaseModel):
    status: SubmissionStatus = SubmissionStatus.PENDING
    kind: SubmissionKind | None = None
    # Player, item or card name (feature 035, for finding accepted submissions to revert).
    q: str = Field(default="", max_length=QUERY_MAX_LENGTH)
    # With status=pending: the On hold tab (true) or the Pending tab (false) (feature 119).
    held: bool = False
    offset: int = Field(default=0, ge=0, le=1_000_000)
    limit: int = Field(default=25, ge=1, le=100)


class ReviewQueueResponse(BaseModel):
    items: list[ReviewItem]
    total: int
    offset: int
    limit: int
    counts: ReviewCounts


ReviewDecision = Literal["accepted", "rejected"]


class TileHistoryItem(BaseModel):
    id: str
    player_name: str
    drop_name: str | None
    progress_weight: float | None
    status: SubmissionStatus
    source: SubmissionSource
    submitted_at: datetime
    has_screenshot: bool
    # The same item as the submission under review.
    same_item: bool
    # Set when this entry looks like the same drop as the one under review (035, 099).
    duplicate_reason: DuplicateReason | None = None
    # Sent by hand and also by DropTracker (102).
    droptracker_confirmed_at: datetime | None = None


class TileHistoryResponse(BaseModel):
    """What a team already has on a tile, shown next to a submission in review (035)."""

    team_id: str
    team_name: str | None
    card_name: str
    progress: float
    requirement: float
    complete: bool
    items: list[TileHistoryItem]
