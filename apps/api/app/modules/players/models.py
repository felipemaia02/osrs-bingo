from dataclasses import dataclass
from datetime import datetime
from typing import Any, NotRequired, TypedDict

from bson import ObjectId


class BuyInRecord(TypedDict):
    status: str
    # The admin who received the payment (feature 023).
    admin_id: ObjectId | None
    updated_at: datetime


@dataclass(frozen=True)
class NewRegistration:
    display_name: str
    account_id: str
    activity: str | None
    teammate_ids: list[str]
    # Requested while the event was already active (feature 037).
    joined_late: bool = False


class PlayerDocument(TypedDict):
    user_id: NotRequired[ObjectId]
    status: NotRequired[str]
    discord_username: NotRequired[str | None]
    _id: ObjectId
    event_id: ObjectId
    team_id: ObjectId | None
    display_name: str
    normalized_display_name: str
    account_id: NotRequired[str]
    activity: NotRequired[str | None]
    teammate_ids: NotRequired[list[ObjectId]]
    agreements_accepted_at: NotRequired[datetime]
    buy_in: NotRequired[BuyInRecord]
    # captain | reviewer (features 023, 064)
    role: NotRequired[str | None]
    # Bosses the player does, marked by an admin for the draft (feature 084).
    bosses: NotRequired[list[str]]
    # Feature 037: late joiners, and when the player was placed in their team.
    joined_late: NotRequired[bool]
    team_assigned_at: NotRequired[datetime | None]
    created_at: datetime
    updated_at: datetime


class RosterDocument(PlayerDocument, total=False):
    """A roster row with its profile experience and lookups (feature 023)."""

    boss_kc_total: int | None
    raids_kc_total: int | None
    ehb_total: float | None
    # The bingo account's own numbers (feature 081); None without WOM data for it.
    account_boss_kc: int | None
    account_raids_kc: int | None
    account_ehb: float | None
    account_count: int | None
    profile_accounts: list[dict[str, Any]]
    timezone: str | None
    tier_override: dict[str, Any] | None
    mate_users: list[dict[str, object]]
    mate_profiles: list[dict[str, object]]
    buy_in_admin: list[dict[str, object]]


class TeamExperience(TypedDict):
    _id: ObjectId
    player_count: int
    boss_kc_total: int
    raids_kc_total: int
    ehb_total: float
    captains: list[str]
