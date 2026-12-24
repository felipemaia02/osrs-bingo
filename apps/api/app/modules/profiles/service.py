from collections.abc import Awaitable, Callable
from contextlib import suppress
from datetime import UTC, datetime, timedelta
from urllib.parse import quote

from bson import ObjectId

from app.core.exceptions import AppException, NotFoundError
from app.modules.auth.schemas import CurrentUser
from app.modules.balance.kc import DEFAULT_EXCLUDED, split_kc
from app.modules.profiles.models import LinkedAccount, ProfileDocument
from app.modules.profiles.repository import ProfileRepository, RsnTakenError
from app.modules.profiles.schemas import (
    MAX_ACCOUNTS,
    MEMBER_SEARCH_LIMIT,
    AccountAdd,
    AccountResponse,
    BalanceTotals,
    MemberResponse,
    Preferences,
    ProfileResponse,
    WikiSyncStatus,
    WomStatus,
    normalize_rsn,
)
from app.modules.profiles.tier import tier_info
from app.modules.profiles.wikisync import WikiSyncClient, WikiSyncUnavailableError
from app.modules.profiles.wikisync import stored as wikisync_document
from app.modules.profiles.wikisync import summary as wikisync_summary
from app.modules.profiles.wom import WomClient, WomStats, WomUnavailableError

REFRESH_COOLDOWN = timedelta(hours=1)
WOM_PROFILE_URL = "https://wiseoldman.net/players/{rsn}"

RSN_TAKEN = "This account is already linked to another player"
RSN_ALREADY_YOURS = "This account is already on your profile"
TOO_MANY_ACCOUNTS = "You can link up to 10 accounts"
MAIN_NEEDS_REPLACEMENT = "Make another account the main before removing this one"
REFRESHED_RECENTLY = "Updated less than an hour ago"
SAME_NAME = "This is already the account's name"
RSN_UNKNOWN = "No OSRS account has this name"

RenameRegistrations = Callable[[str, str, str], Awaitable[None]]


def has_wom_stats(account: LinkedAccount) -> bool:
    """Counts for team balance and can join events: WOM stats stored and not marked not found.

    While WOM is unreachable, the last stored stats still count (feature 021).
    """
    return account["wom_status"] != WomStatus.NOT_FOUND and account.get("boss_kc") is not None


def main_rsn(profile: ProfileDocument | None) -> str | None:
    accounts = profile["accounts"] if profile else []
    return next((account["rsn"] for account in accounts if account["is_main"]), None)


class ProfileService:
    """Linked OSRS accounts with cached Wise Old Man stats (feature 021)."""

    def __init__(
        self,
        profiles: ProfileRepository,
        wom: WomClient,
        wikisync: WikiSyncClient | None = None,
        quest_points: Callable[[], Awaitable[dict[str, int]]] | None = None,
        excluded_bosses: Callable[[], Awaitable[list[str]]] | None = None,
        rename_registrations: RenameRegistrations | None = None,
    ) -> None:
        self._profiles = profiles
        self._wom = wom
        # Quests and diaries (feature 034); optional so WOM keeps working without them.
        self._wikisync = wikisync
        self._quest_points = quest_points
        # Bosses left out of the boss KC total (feature 039).
        self._excluded_bosses = excluded_bosses
        # Event registrations take an account's new name (feature 115).
        self._rename_registrations = rename_registrations

    async def get(self, user: CurrentUser) -> ProfileResponse:
        return await self._profile(user, await self._profiles.get_or_create(user.id))

    async def members(self, user: CurrentUser, search: str) -> list[MemberResponse]:
        rows = await self._profiles.search_members(
            search.strip(), normalize_rsn(search), user.id, MEMBER_SEARCH_LIMIT
        )
        return [
            MemberResponse(
                user_id=str(row["_id"]), username=row["username"], main_rsn=main_rsn(profile)
            )
            for row, profile in rows
        ]

    async def set_preferences(self, user: CurrentUser, preferences: Preferences) -> ProfileResponse:
        await self._profiles.get_or_create(user.id)
        document = await self._profiles.save_preferences(user.id, preferences.model_dump())
        return await self._profile(user, document)

    async def add_account(self, user: CurrentUser, payload: AccountAdd) -> ProfileResponse:
        profile = await self._profiles.get_or_create(user.id)
        accounts = list(profile["accounts"])
        normalized = normalize_rsn(payload.rsn)
        if any(account["normalized"] == normalized for account in accounts):
            raise AppException(409, RSN_ALREADY_YOURS)
        if len(accounts) >= MAX_ACCOUNTS:
            raise AppException(409, TOO_MANY_ACCOUNTS)
        account: LinkedAccount = {
            "id": str(ObjectId()),
            "rsn": payload.rsn,
            "normalized": normalized,
            "is_main": not accounts,
            "wom_status": WomStatus.UNAVAILABLE,
        }
        accounts.append(account)
        return await self._sync_and_save(user, accounts, account, track=False)

    async def remove_account(self, user: CurrentUser, account_id: str) -> ProfileResponse:
        accounts = await self._accounts(user)
        account = self._find(accounts, account_id)
        if account["is_main"] and len(accounts) > 1:
            raise AppException(409, MAIN_NEEDS_REPLACEMENT)
        return await self._save(user, [item for item in accounts if item["id"] != account_id])

    async def make_main(self, user: CurrentUser, account_id: str) -> ProfileResponse:
        accounts = await self._accounts(user)
        self._find(accounts, account_id)
        for account in accounts:
            account["is_main"] = account["id"] == account_id
        return await self._save(user, accounts)

    async def refresh(self, user: CurrentUser, account_id: str) -> ProfileResponse:
        accounts = await self._accounts(user)
        account = self._find(accounts, account_id)
        checked = account.get("checked_at")
        found = account["wom_status"] == WomStatus.FOUND
        # Accounts read before combat levels (021), all skills (032) or WikiSync (034) existed
        # may update right away to fill them.
        fields = (
            ("combat", "skills", "bosses", "wikisync")
            if self._wikisync
            else ("combat", "skills", "bosses")
        )
        complete = all(account.get(field) is not None for field in fields)
        recent = checked is not None and self._utc(checked) > datetime.now(UTC) - REFRESH_COOLDOWN
        if found and complete and recent:
            raise AppException(429, REFRESHED_RECENTLY)
        return await self._sync_and_save(user, accounts, account, track=False)

    async def track(self, user: CurrentUser, account_id: str) -> ProfileResponse:
        accounts = await self._accounts(user)
        account = self._find(accounts, account_id)
        return await self._sync_and_save(user, accounts, account, track=True)

    async def rename_account(
        self, user: CurrentUser, account_id: str, payload: AccountAdd
    ) -> ProfileResponse:
        """The owner says the account changed its RSN (feature 115): WOM is told, the new name
        must exist and the account keeps its stats until the new name is read."""
        accounts = await self._accounts(user)
        account = self._find(accounts, account_id)
        normalized = normalize_rsn(payload.rsn)
        if normalized == account["normalized"]:
            raise AppException(409, SAME_NAME)
        if any(item["normalized"] == normalized for item in accounts):
            raise AppException(409, RSN_ALREADY_YOURS)
        with suppress(WomUnavailableError):  # the new name is read on its own below
            await self._wom.submit_name_change(account["rsn"], payload.rsn)
        renamed: LinkedAccount = {**account, "rsn": payload.rsn, "normalized": normalized}
        renamed.pop("wom_id", None)  # the old id still answers with the old name
        await self._sync(renamed, track=False)
        if renamed["wom_status"] == WomStatus.NOT_FOUND:
            raise AppException(422, RSN_UNKNOWN)
        accounts = [renamed if item["id"] == account_id else item for item in accounts]
        return await self._save(user, accounts, renamed)

    async def _sync_and_save(
        self, user: CurrentUser, accounts: list[LinkedAccount], account: LinkedAccount, track: bool
    ) -> ProfileResponse:
        """Reads the account and saves it, taking the name WOM now gives its player."""
        current = await self._sync(account, track)
        renamed = current is not None and self._take_name(accounts, account, current)
        return await self._save(user, accounts, account if renamed else None)

    @staticmethod
    def _take_name(accounts: list[LinkedAccount], account: LinkedAccount, rsn: str) -> bool:
        """Renames the account unless the name is unchanged or another own account has it."""
        normalized = normalize_rsn(rsn)
        if not rsn or normalized == account["normalized"]:
            return False
        if any(item["normalized"] == normalized for item in accounts):
            return False
        account["rsn"], account["normalized"] = rsn, normalized
        return True

    async def _sync(self, account: LinkedAccount, track: bool) -> str | None:
        """Reads WOM and WikiSync; returns the player's current name when WOM found the account
        by identity (its id or an approved name change), which may differ from the stored one."""
        current = await self._sync_wom(account, track)
        await self._sync_wikisync(account)
        return current

    async def _sync_wikisync(self, account: LinkedAccount) -> None:
        """Quests and diaries; on failure the last data is kept (never blocks WOM)."""
        if self._wikisync is None:
            return
        now = datetime.now(UTC)
        try:
            data = await self._wikisync.player(account["rsn"])
        except WikiSyncUnavailableError:
            if not account.get("wikisync"):
                account["wikisync"] = {"status": WikiSyncStatus.UNAVAILABLE, "checked_at": now}
            return
        if data is None:
            account["wikisync"] = {"status": WikiSyncStatus.NOT_FOUND, "checked_at": now}
            return
        points = await self._quest_points() if self._quest_points else {}
        account["wikisync"] = wikisync_document(data, points, now)

    async def _sync_wom(self, account: LinkedAccount, track: bool) -> str | None:
        """Reads the account on WOM; on failure the last stats are kept. Returns WOM's name for
        the player when it was found by identity."""
        try:
            stats, by_identity = await self._read_wom(account, track)
        except WomUnavailableError:
            account["wom_status"] = WomStatus.UNAVAILABLE
            return None
        account["checked_at"] = datetime.now(UTC)
        if stats is None:
            account["wom_status"] = WomStatus.NOT_FOUND
            return None
        self._apply(account, stats)
        return stats.display_name if by_identity else None

    async def _read_wom(self, account: LinkedAccount, track: bool) -> tuple[WomStats | None, bool]:
        """By WOM id first (it survives name changes, feature 115), then by name, asking WOM to
        track names it doesn't know (players WOM never saw read as not found), and last
        following an approved WOM name change away from the stored name."""
        wom_id = account.get("wom_id")
        if wom_id is not None and not track:
            stats = await self._wom.player_by_id(wom_id)
            if stats is not None:
                return stats, True
        stats = None if track else await self._wom.player(account["rsn"])
        if stats is None:
            stats = await self._wom.track(account["rsn"])
        if stats is not None:
            return stats, False
        return await self._wom.renamed(account["rsn"]), True

    @staticmethod
    def _apply(account: LinkedAccount, stats: WomStats) -> None:
        account["wom_status"] = WomStatus.FOUND
        account["total_level"] = stats.total_level
        account["ehp"] = stats.ehp
        account["ehb"] = stats.ehb
        account["boss_kc"] = stats.boss_kc
        account["combat"] = stats.combat
        account["skills"] = stats.skills
        account["bosses"] = stats.bosses
        account["wom_updated_at"] = stats.updated_at
        if stats.wom_id is not None:
            account["wom_id"] = stats.wom_id

    async def _accounts(self, user: CurrentUser) -> list[LinkedAccount]:
        return list((await self._profiles.get_or_create(user.id))["accounts"])

    async def _save(
        self,
        user: CurrentUser,
        accounts: list[LinkedAccount],
        renamed: LinkedAccount | None = None,
    ) -> ProfileResponse:
        try:
            document = await self._profiles.save_accounts(user.id, accounts)
        except RsnTakenError as exc:
            raise AppException(409, RSN_TAKEN) from exc
        if renamed is not None and self._rename_registrations is not None:
            await self._rename_registrations(user.id, renamed["id"], renamed["rsn"])
        return await self._profile(user, document)

    @staticmethod
    def _find(accounts: list[LinkedAccount], account_id: str) -> LinkedAccount:
        account = next((item for item in accounts if item["id"] == account_id), None)
        if account is None:
            raise NotFoundError("Account")
        return account

    @staticmethod
    def _utc(moment: datetime) -> datetime:
        return moment if moment.tzinfo else moment.replace(tzinfo=UTC)

    @classmethod
    def _utc_or_none(cls, moment: datetime | None) -> datetime | None:
        return cls._utc(moment) if moment else None

    async def _profile(self, user: CurrentUser, document: ProfileDocument) -> ProfileResponse:
        excluded = (
            await self._excluded_bosses() if self._excluded_bosses else list(DEFAULT_EXCLUDED)
        )
        return self._response(user, document, excluded)

    @classmethod
    def _response(
        cls, user: CurrentUser, document: ProfileDocument, excluded: list[str]
    ) -> ProfileResponse:
        accounts = sorted(document["accounts"], key=lambda item: not item["is_main"])
        counted = [item for item in accounts if has_wom_stats(item)]
        split = [split_kc(item.get("bosses"), item.get("boss_kc"), excluded) for item in counted]
        character = document.get("character")
        return ProfileResponse(
            **tier_info(accounts, document.get("tier_override")).model_dump(),
            discord_id=user.discord_id,
            username=user.username,
            timezone=document.get("timezone"),
            activity=document.get("activity"),
            character_version=character["version"] if character else None,
            accounts=[
                AccountResponse(
                    id=item["id"],
                    rsn=item["rsn"],
                    is_main=item["is_main"],
                    wom_status=WomStatus(item["wom_status"]),
                    total_level=item.get("total_level"),
                    ehp=item.get("ehp"),
                    ehb=item.get("ehb"),
                    boss_kc=item.get("boss_kc"),
                    combat=item.get("combat"),
                    skills=item.get("skills"),
                    bosses=item.get("bosses"),
                    wikisync=wikisync_summary(item.get("wikisync")),
                    wom_updated_at=cls._utc_or_none(item.get("wom_updated_at")),
                    checked_at=cls._utc_or_none(item.get("checked_at")),
                    wom_url=WOM_PROFILE_URL.format(rsn=quote(item["rsn"])),
                )
                for item in accounts
            ],
            totals=BalanceTotals(
                boss_kc=sum(kc[0] for kc in split),
                raids_kc=sum(kc[1] for kc in split),
                ehb=round(sum(item.get("ehb") or 0 for item in counted), 2),
                counted=len(counted),
                total=len(accounts),
                not_found=[
                    item["rsn"] for item in accounts if item["wom_status"] == WomStatus.NOT_FOUND
                ],
            ),
        )
