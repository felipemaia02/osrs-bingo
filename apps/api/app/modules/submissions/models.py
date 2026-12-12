from datetime import datetime
from typing import Any, NotRequired, TypedDict

from bson import ObjectId


class ScreenshotFile(TypedDict):
    key: str
    type: str
    sha256: str


class TileOption(TypedDict):
    """A main-board tile an automatic drop could count on (feature 110)."""

    position: int
    drop_key: str


class SubmissionDocument(TypedDict):
    _id: ObjectId
    event_id: ObjectId
    team_id: ObjectId
    player_id: ObjectId
    user_id: ObjectId
    kind: str
    status: str
    position: int
    row: int
    column: int
    card_id: str
    card_revision: int
    card_name: str
    requires_preverification: bool
    drop_key: str | None
    drop_name: str | None
    progress_weight: float | None
    quantity: int
    note: str | None
    preverification_note: NotRequired[str | None]
    screenshot_key: str
    screenshot_type: str
    # Manual uploads (feature 035): the exact same file flags a possible duplicate.
    screenshot_sha256: NotRequired[str]
    # Images 2..N of a submission sent with several (feature 093), in the order sent; the
    # first one stays in the fields above.
    more_screenshots: NotRequired[list[ScreenshotFile]]
    submitted_at: datetime
    reviewed_at: NotRequired[datetime | None]
    reviewed_by: NotRequired[str | None]
    reviewer_name: NotRequired[str | None]
    rejection_reason: NotRequired[str | None]
    rejection_note: NotRequired[str | None]
    # Present only while a pre-verification is pending or accepted (unique per
    # event, player and position), so a rejected one can be sent again.
    preverification_gate: NotRequired[str]
    # Automatic drops from DropTracker (feature 030): no stored screenshot, the
    # DropTracker image instead, and the drop id (unique per board position).
    source: NotRequired[str]
    droptracker_drop_id: NotRequired[int]
    screenshot_url: NotRequired[str | None]
    # A manual (or bot) drop that DropTracker also sent (feature 102): the drop's time and
    # image and ID (`droptracker_confirms`; `droptracker_drop_id` before feature 105).
    droptracker_confirms: NotRequired[int]
    droptracker_received_at: NotRequired[datetime]
    droptracker_image_url: NotRequired[str | None]
    # A DropTracker drop that fits several main-board tiles (feature 110): one submission, and the
    # reviewer picks the tile it counts on when accepting. Removed once accepted.
    tile_options: NotRequired[list[TileOption]]
    # Sent through a Discord bot (feature 048): the bot key's name.
    bot_key_name: NotRequired[str]
    # "Check your screenshot" answers of a drop sent from the site (feature 120).
    proof_checklist: NotRequired[dict[str, Any]]
    # A pending submission put on hold by a reviewer (feature 119); still pending everywhere
    # else, only the review queue tells them apart. Removed when decided or released.
    held_at: NotRequired[datetime]
    held_by: NotRequired[str]
    held_by_name: NotRequired[str]
    hold_note: NotRequired[str | None]
    # An accepted submission undone by an admin (feature 035).
    reverted_at: NotRequired[datetime]
    reverted_by: NotRequired[str]
