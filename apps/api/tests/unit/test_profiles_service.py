from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock

import pytest
from bson import ObjectId

from app.core.exceptions import AppException, NotFoundError
from app.modules.auth.schemas import CurrentUser
from app.modules.profiles.models import LinkedAccount, ProfileDocument
from app.modules.profiles.repository import RsnTakenError
from app.modules.profiles.schemas import AccountAdd, Preferences, normalize_rsn
from app.modules.profiles.service import ProfileService
from app.modules.profiles.wom import WomStats, WomUnavailableError

USER = CurrentUser(id=str(ObjectId()), discord_id="1", username="Holy Hal", is_admin=False)


def stats(boss_kc: int = 100, ehb: float = 10.5) -> WomStats:
    combat = {"attack": 99, "strength": 99, "defence": 90}
    skills = {**combat, "slayer": 95}
    bosses = {"vorkath": boss_kc}
    return WomStats(
        "Main", 2000, 900.0, ehb, boss_kc, combat, skills, bosses, datetime(2026, 10, 1, tzinfo=UTC)
    )


class FakeProfiles:
    """In-memory profile store that mimics the unique RSN index."""

    def __init__(self) -> None:
        self.document: ProfileDocument = {
            "_id": ObjectId(USER.id),
            "accounts": [],
            "created_at": datetime.now(UTC),
            "updated_at": datetime.now(UTC),
        }  # type: ignore[typeddict-item]
        self.taken: set[str] = set()

    async def get_or_create(self, user_id: str) -> ProfileDocument:
        return self.document

    async def save_accounts(self, user_id: str, accounts: list[LinkedAccount]) -> ProfileDocument:
        if any(account["normalized"] in self.taken for account in accounts):
            raise RsnTakenError
        self.document = {**self.document, "accounts": [dict(a) for a in accounts]}  # type: ignore[typeddict-item]
        return self.document

    async def save_preferences(self, user_id: str, preferences: dict[str, Any]) -> ProfileDocument:
        self.document = {**self.document, **preferences}  # type: ignore[typeddict-item]
        return self.document


@pytest.fixture
def wom() -> AsyncMock:
    client = AsyncMock()
    client.player.return_value = stats()
    client.track.return_value = stats()
    client.renamed.return_value = None
    return client


@pytest.fixture
def profiles() -> FakeProfiles:
    return FakeProfiles()


@pytest.fixture
def service(profiles: FakeProfiles, wom: AsyncMock) -> ProfileService:
    return ProfileService(profiles, wom)  # type: ignore[arg-type]


async def test_first_account_is_main_and_others_are_alts(service: ProfileService) -> None:
    await service.add_account(USER, AccountAdd(rsn="Main"))
    profile = await service.add_account(USER, AccountAdd(rsn="Alt  One"))

    assert [(a.rsn, a.is_main) for a in profile.accounts] == [("Main", True), ("Alt One", False)]
    assert profile.accounts[0].wom_url == "https://wiseoldman.net/players/Main"
    assert profile.accounts[0].combat == {"attack": 99, "strength": 99, "defence": 90}
    assert profile.accounts[0].skills is not None and profile.accounts[0].skills["slayer"] == 95
    assert profile.totals.boss_kc == 200 and profile.totals.ehb == 21.0


async def test_rsn_is_unique_per_user_ignoring_case_and_separators(
    service: ProfileService, profiles: FakeProfiles
) -> None:
    await service.add_account(USER, AccountAdd(rsn="Iron_Hal"))

    with pytest.raises(AppException) as mine:
        await service.add_account(USER, AccountAdd(rsn="iron hal"))
    assert mine.value.status_code == 409

    profiles.taken.add(normalize_rsn("Zezima"))
    with pytest.raises(AppException) as other:
        await service.add_account(USER, AccountAdd(rsn="Zezima"))
    assert "another player" in other.value.detail


async def test_accounts_are_limited_to_ten(service: ProfileService) -> None:
    for index in range(10):
        await service.add_account(USER, AccountAdd(rsn=f"Acc{index}"))

    with pytest.raises(AppException):
        await service.add_account(USER, AccountAdd(rsn="Acc10"))


async def test_not_found_accounts_are_listed_and_excluded_from_totals(
    service: ProfileService, wom: AsyncMock
) -> None:
    await service.add_account(USER, AccountAdd(rsn="Main"))
    wom.player.return_value = None
    wom.track.return_value = None  # the RSN doesn't exist in OSRS either
    profile = await service.add_account(USER, AccountAdd(rsn="Ghost"))

    assert profile.accounts[1].wom_status == "not_found"
    assert profile.totals.counted == 1 and profile.totals.total == 2
    assert profile.totals.not_found == ["Ghost"]

    wom.track.return_value = stats(boss_kc=5)
    tracked = await service.track(USER, profile.accounts[1].id)
    assert tracked.accounts[1].wom_status == "found" and tracked.totals.boss_kc == 105


async def test_unavailable_wom_keeps_the_last_stats(
    service: ProfileService, profiles: FakeProfiles, wom: AsyncMock
) -> None:
    profile = await service.add_account(USER, AccountAdd(rsn="Main"))
    profiles.document["accounts"][0]["checked_at"] = datetime.now(UTC) - timedelta(hours=2)
    wom.player.side_effect = WomUnavailableError

    refreshed = await service.refresh(USER, profile.accounts[0].id)

    assert refreshed.accounts[0].wom_status == "unavailable"
    assert refreshed.accounts[0].boss_kc == 100
    assert refreshed.totals.counted == 1 and refreshed.totals.boss_kc == 100

    # Unavailable accounts can retry right away.
    wom.player.side_effect = None
    again = await service.refresh(USER, profile.accounts[0].id)
    assert again.accounts[0].wom_status == "found"


async def test_new_account_while_wom_is_down_is_unavailable(
    service: ProfileService, wom: AsyncMock
) -> None:
    wom.player.side_effect = WomUnavailableError

    profile = await service.add_account(USER, AccountAdd(rsn="Main"))

    assert profile.accounts[0].wom_status == "unavailable"
    assert profile.totals.counted == 0


async def test_refresh_waits_an_hour_between_updates(
    service: ProfileService, profiles: FakeProfiles, wom: AsyncMock
) -> None:
    profile = await service.add_account(USER, AccountAdd(rsn="Main"))

    with pytest.raises(AppException) as early:
        await service.refresh(USER, profile.accounts[0].id)
    assert early.value.status_code == 429

    profiles.document["accounts"][0]["checked_at"] = datetime.now(UTC) - timedelta(minutes=61)
    wom.player.return_value = stats(boss_kc=150)
    refreshed = await service.refresh(USER, profile.accounts[0].id)
    assert refreshed.accounts[0].boss_kc == 150


async def test_make_main_and_remove_rules(service: ProfileService) -> None:
    main = (await service.add_account(USER, AccountAdd(rsn="Main"))).accounts[0]
    alt = (await service.add_account(USER, AccountAdd(rsn="Alt"))).accounts[1]

    with pytest.raises(AppException):
        await service.remove_account(USER, main.id)

    swapped = await service.make_main(USER, alt.id)
    assert [(a.rsn, a.is_main) for a in swapped.accounts] == [("Alt", True), ("Main", False)]

    after = await service.remove_account(USER, main.id)
    assert [a.rsn for a in after.accounts] == ["Alt"]
    assert (await service.remove_account(USER, alt.id)).accounts == []

    with pytest.raises(NotFoundError):
        await service.make_main(USER, alt.id)


async def test_preferences_are_saved(service: ProfileService) -> None:
    profile = await service.set_preferences(
        USER,
        Preferences(timezone="America/Sao_Paulo", activity="over_3h"),  # type: ignore[arg-type]
    )

    assert profile.timezone == "America/Sao_Paulo" and profile.activity == "over_3h"
    with pytest.raises(ValueError):
        Preferences(timezone="Mars/Olympus_Mons")


def test_rsn_input_is_validated() -> None:
    assert AccountAdd(rsn="  Holy   Hal ").rsn == "Holy Hal"
    with pytest.raises(ValueError):
        AccountAdd(rsn="way-too-long-name")
    with pytest.raises(ValueError):
        AccountAdd(rsn="bad!name")


async def test_accounts_without_combat_levels_can_update_right_away(
    service: ProfileService, profiles: FakeProfiles, wom: AsyncMock
) -> None:
    profile = await service.add_account(USER, AccountAdd(rsn="Main"))
    del profiles.document["accounts"][0]["combat"]

    refreshed = await service.refresh(USER, profile.accounts[0].id)

    assert refreshed.accounts[0].combat == {"attack": 99, "strength": 99, "defence": 90}


async def test_member_search_shows_username_and_main_rsn() -> None:
    friend, loner = ObjectId(), ObjectId()
    repository = AsyncMock()
    repository.search_members.return_value = [
        (
            {"_id": friend, "username": "monk.mateus"},
            {
                "accounts": [
                    {"rsn": "Alt", "is_main": False},
                    {"rsn": "Monk Mateus", "is_main": True},
                ]
            },
        ),
        ({"_id": loner, "username": "mo.fish"}, None),
    ]
    service = ProfileService(repository, AsyncMock())

    members = await service.members(USER, " Monk_M ")

    repository.search_members.assert_awaited_once_with("Monk_M", "monk m", USER.id, 10)
    assert [(m.user_id, m.username, m.main_rsn) for m in members] == [
        (str(friend), "monk.mateus", "Monk Mateus"),
        (str(loner), "mo.fish", None),
    ]


async def test_untracked_players_are_tracked_when_added(
    service: ProfileService, wom: AsyncMock
) -> None:
    wom.player.return_value = None  # WOM never saw this RSN
    wom.track.return_value = stats(boss_kc=42)

    profile = await service.add_account(USER, AccountAdd(rsn="Newbie"))

    assert profile.accounts[0].wom_status == "found" and profile.accounts[0].boss_kc == 42
    wom.track.assert_awaited_once_with("Newbie")


async def test_accounts_without_all_skills_can_update_right_away(
    service: ProfileService, profiles: FakeProfiles, wom: AsyncMock
) -> None:
    profile = await service.add_account(USER, AccountAdd(rsn="Main"))
    assert profiles.document["accounts"][0]["skills"] == {
        "attack": 99,
        "strength": 99,
        "defence": 90,
        "slayer": 95,
    }
    del profiles.document["accounts"][0]["skills"]

    await service.refresh(USER, profile.accounts[0].id)

    assert profiles.document["accounts"][0]["skills"]["slayer"] == 95


def named(name: str, wom_id: int = 42, boss_kc: int = 100) -> WomStats:
    return replace(stats(boss_kc), display_name=name, wom_id=wom_id)


def renaming_service(profiles: FakeProfiles, wom: AsyncMock) -> tuple[ProfileService, AsyncMock]:
    registrations = AsyncMock()
    service = ProfileService(profiles, wom, rename_registrations=registrations)  # type: ignore[arg-type]
    return service, registrations


def make_stale(profiles: FakeProfiles) -> None:
    for account in profiles.document["accounts"]:
        account["checked_at"] = datetime.now(UTC) - timedelta(hours=2)


async def test_refresh_by_wom_id_takes_the_new_name_and_renames_registrations(
    profiles: FakeProfiles, wom: AsyncMock
) -> None:
    service, registrations = renaming_service(profiles, wom)
    wom.player.return_value = named("Old Name")
    added = await service.add_account(USER, AccountAdd(rsn="Old Name"))
    assert profiles.document["accounts"][0]["wom_id"] == 42
    registrations.assert_not_awaited()
    make_stale(profiles)
    wom.player_by_id.return_value = named("New Name", boss_kc=150)

    profile = await service.refresh(USER, added.accounts[0].id)

    wom.player_by_id.assert_awaited_once_with(42)
    assert profile.accounts[0].rsn == "New Name" and profile.accounts[0].boss_kc == 150
    assert profiles.document["accounts"][0]["normalized"] == "new name"
    registrations.assert_awaited_once_with(USER.id, added.accounts[0].id, "New Name")


async def test_a_name_gone_from_wom_follows_the_approved_name_change(
    profiles: FakeProfiles, wom: AsyncMock
) -> None:
    service, registrations = renaming_service(profiles, wom)
    added = await service.add_account(USER, AccountAdd(rsn="Old Name"))  # read before 115: no id
    make_stale(profiles)
    wom.player.return_value = wom.track.return_value = None
    wom.renamed.return_value = named("New Name")

    profile = await service.refresh(USER, added.accounts[0].id)

    wom.renamed.assert_awaited_once_with("Old Name")
    assert profile.accounts[0].rsn == "New Name" and profile.accounts[0].wom_status == "found"
    assert profiles.document["accounts"][0]["wom_id"] == 42
    registrations.assert_awaited_once_with(USER.id, added.accounts[0].id, "New Name")


async def test_automatic_renames_skip_a_name_another_own_account_has(
    profiles: FakeProfiles, wom: AsyncMock
) -> None:
    service, registrations = renaming_service(profiles, wom)
    wom.player.return_value = named("Old Name")
    added = await service.add_account(USER, AccountAdd(rsn="Old Name"))
    wom.player.return_value = named("New Name", wom_id=43)
    await service.add_account(USER, AccountAdd(rsn="New Name"))
    make_stale(profiles)
    wom.player_by_id.return_value = named("New Name")

    profile = await service.refresh(USER, added.accounts[0].id)

    assert [account.rsn for account in profile.accounts] == ["Old Name", "New Name"]
    registrations.assert_not_awaited()


async def test_owner_renames_an_account_and_wom_is_told(
    profiles: FakeProfiles, wom: AsyncMock
) -> None:
    service, registrations = renaming_service(profiles, wom)
    wom.player.return_value = named("Old Name")
    added = await service.add_account(USER, AccountAdd(rsn="Old Name"))
    wom.player.return_value = named("New Name", wom_id=99, boss_kc=150)

    profile = await service.rename_account(USER, added.accounts[0].id, AccountAdd(rsn="New Name"))

    wom.submit_name_change.assert_awaited_once_with("Old Name", "New Name")
    wom.player_by_id.assert_not_awaited()  # the old id would still answer with the old name
    wom.player.assert_awaited_with("New Name")
    assert profile.accounts[0].rsn == "New Name" and profile.accounts[0].is_main
    assert profile.accounts[0].boss_kc == 150
    assert profiles.document["accounts"][0]["wom_id"] == 99
    registrations.assert_awaited_once_with(USER.id, added.accounts[0].id, "New Name")


async def test_renaming_still_works_while_wom_refuses_the_name_change(
    profiles: FakeProfiles, wom: AsyncMock
) -> None:
    service, _ = renaming_service(profiles, wom)
    added = await service.add_account(USER, AccountAdd(rsn="Old Name"))
    wom.submit_name_change.side_effect = WomUnavailableError
    wom.player.side_effect = WomUnavailableError

    profile = await service.rename_account(USER, added.accounts[0].id, AccountAdd(rsn="New Name"))

    assert profile.accounts[0].rsn == "New Name"
    assert profile.accounts[0].wom_status == "unavailable" and profile.accounts[0].boss_kc == 100


async def test_renaming_refuses_same_own_taken_and_unknown_names(
    profiles: FakeProfiles, wom: AsyncMock
) -> None:
    service, registrations = renaming_service(profiles, wom)
    added = await service.add_account(USER, AccountAdd(rsn="Old Name"))
    await service.add_account(USER, AccountAdd(rsn="Alt"))
    account_id = added.accounts[0].id

    with pytest.raises(AppException) as same:
        await service.rename_account(USER, account_id, AccountAdd(rsn="old_name"))
    with pytest.raises(AppException) as own:
        await service.rename_account(USER, account_id, AccountAdd(rsn="alt"))
    profiles.taken.add("taken")
    with pytest.raises(AppException) as taken:
        await service.rename_account(USER, account_id, AccountAdd(rsn="Taken"))
    wom.player.return_value = wom.track.return_value = None
    with pytest.raises(AppException) as unknown:
        await service.rename_account(USER, account_id, AccountAdd(rsn="Typo"))

    assert [error.value.status_code for error in (same, own, taken, unknown)] == [
        409,
        409,
        409,
        422,
    ]
    assert profiles.document["accounts"][0]["rsn"] == "Old Name"
    registrations.assert_not_awaited()
