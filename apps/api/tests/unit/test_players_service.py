from datetime import UTC, datetime
from unittest.mock import AsyncMock

import pytest
from bson import ObjectId
from pydantic import ValidationError

from app.core.exceptions import ConflictError, DomainValidationError, NotFoundError
from app.modules.administration.repository import AdministrationRepository
from app.modules.events.repository import EventRepository
from app.modules.events.schemas import EventStatus
from app.modules.players.models import NewRegistration
from app.modules.players.repository import CaptainTakenError, PlayerRepository
from app.modules.players.roster import to_player_response, to_roster_entry
from app.modules.players.schemas import (
    BuyInStatus,
    DraftAssignment,
    DraftSave,
    JoinRequest,
    ParticipantRole,
    ParticipationUpdate,
    PlayerListQuery,
    PlayerUpdate,
    RegistrationStatus,
)
from app.modules.players.service import PlayerService
from app.modules.profiles.repository import ProfileRepository
from app.modules.profiles.schemas import ProgressionTier, TierOverrideRequest
from app.modules.teams.repository import TeamRepository

EVENT_ID, USER_ID, PLAYER_ID, TEAM_ID = (str(ObjectId()) for _ in range(4))
MAIN_ID, GHOST_ID, FRIEND_ID = (str(ObjectId()) for _ in range(3))
PROFILE = {
    "_id": ObjectId(USER_ID),
    "accounts": [
        {
            "id": MAIN_ID,
            "rsn": "Thunder Crab",
            "is_main": True,
            "wom_status": "found",
            "boss_kc": 10,
        },
        {"id": GHOST_ID, "rsn": "Ghost", "is_main": False, "wom_status": "not_found"},
    ],
}


def join(account_id: str = MAIN_ID, teammates: list[str] | None = None) -> JoinRequest:
    return JoinRequest(
        account_id=account_id,
        activity="one_to_three_h",  # type: ignore[arg-type]
        teammate_ids=teammates or [],
        accept_rules=True,
        accept_drop_account=True,
        accept_team=True,
    )


def registration(status: RegistrationStatus = RegistrationStatus.PENDING) -> dict[str, object]:
    now = datetime.now(UTC)
    return {
        "_id": ObjectId(PLAYER_ID),
        "event_id": ObjectId(EVENT_ID),
        "user_id": ObjectId(USER_ID),
        "team_id": None,
        "status": status,
        "display_name": "Thunder Crab",
        "normalized_display_name": "thunder crab",
        "account_id": MAIN_ID,
        "activity": "one_to_three_h",
        "buy_in": {"status": "pending", "admin_id": None, "updated_at": now},
        "created_at": now,
        "updated_at": now,
    }


@pytest.fixture
def repositories() -> tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock]:
    players, teams, events = (
        AsyncMock(spec=PlayerRepository),
        AsyncMock(spec=TeamRepository),
        AsyncMock(spec=EventRepository),
    )
    events.get.return_value = {"status": EventStatus.DRAFT}
    players.get_for_user.return_value = None
    players.create.return_value = registration()
    profiles = AsyncMock(spec=ProfileRepository)
    profiles.get.return_value = PROFILE
    profiles.existing_user_ids.side_effect = lambda ids: set(ids) & {FRIEND_ID}
    administration = AsyncMock(spec=AdministrationRepository)
    service = PlayerService(players, teams, events, profiles, administration)
    return service, players, teams, events


async def test_registration_starts_pending_without_team(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, teams, _ = repositories
    result = await service.create(EVENT_ID, join(teammates=[FRIEND_ID]), USER_ID)
    assert result.status == RegistrationStatus.PENDING
    assert result.team_id is None
    assert result.account_id == MAIN_ID and result.buy_in_status == BuyInStatus.PENDING
    players.create.assert_awaited_once_with(
        EVENT_ID,
        NewRegistration("Thunder Crab", MAIN_ID, "one_to_three_h", [FRIEND_ID]),
        USER_ID,
    )
    teams.get.assert_not_awaited()


async def test_finished_events_refuse_every_registration_change(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, _, events = repositories
    events.get.return_value = {"status": EventStatus.FINISHED}
    operations = [
        service.approve(EVENT_ID, PLAYER_ID),
        service.approve_all(EVENT_ID),
        service.update(EVENT_ID, PLAYER_ID, PlayerUpdate(team_id=TEAM_ID)),
        service.remove(EVENT_ID, PLAYER_ID),
    ]
    for operation in operations:
        with pytest.raises(ConflictError, match="Only draft"):
            await operation
    with pytest.raises(ConflictError, match="isn't taking new players"):
        await service.create(EVENT_ID, join(), USER_ID)
    players.create.assert_not_awaited()
    players.update.assert_not_awaited()
    players.remove.assert_not_awaited()


async def test_joining_an_active_event_needs_open_registrations(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    """037/085: active events take new players only while open; they're marked late."""
    service, players, _, events = repositories
    events.get.return_value = {"status": EventStatus.ACTIVE}
    with pytest.raises(ConflictError, match="isn't taking new players"):
        await service.create(EVENT_ID, join(), USER_ID)
    players.create.assert_not_awaited()

    events.get.return_value = {"status": EventStatus.ACTIVE, "registration_open": True}
    players.get_for_user.return_value = None
    players.create.return_value = registration()
    await service.create(EVENT_ID, join(), USER_ID)
    assert players.create.await_args.args[1].joined_late is True


async def test_during_the_event_only_players_without_a_team_change(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    """037: approve, place in a team or remove only players still without a team."""
    service, players, teams, events = repositories
    events.get.return_value = {"status": EventStatus.ACTIVE}
    teams.get.return_value = {"_id": ObjectId(TEAM_ID)}
    players.update.return_value = None
    players.get.return_value = registration(RegistrationStatus.APPROVED)

    with pytest.raises(ConflictError, match="can't be moved or removed"):
        await service.update(EVENT_ID, PLAYER_ID, PlayerUpdate(team_id=TEAM_ID))
    assert players.update.await_args.kwargs == {"only_without_team": True}
    with pytest.raises(ConflictError, match="can't be moved or removed"):
        await service.update(EVENT_ID, PLAYER_ID, PlayerUpdate(team_id=None))

    players.remove_selected.return_value = 1
    await service.remove_selected(EVENT_ID, [PLAYER_ID])
    assert players.remove_selected.await_args.kwargs == {"only_without_team": True}


async def test_registration_requires_existing_event(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, _, events = repositories
    events.get.return_value = None
    with pytest.raises(NotFoundError, match="Event"):
        await service.create(EVENT_ID, join(), USER_ID)
    players.create.assert_not_awaited()


async def test_duplicate_user_or_name_returns_conflict(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, _, _ = repositories
    players.get_for_user.return_value = registration()
    with pytest.raises(ConflictError, match="Already registered"):
        await service.create(EVENT_ID, join(), USER_ID)
    players.create.assert_not_awaited()
    players.get_for_user.return_value = None
    players.create.return_value = None
    with pytest.raises(ConflictError, match="Registration already exists"):
        await service.create(EVENT_ID, join(), USER_ID)


async def test_removed_player_can_join_again_with_another_account(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, _, _ = repositories
    players.get_for_user.return_value = registration(RegistrationStatus.REMOVED)
    players.rejoin.return_value = registration()

    result = await service.create(EVENT_ID, join(), USER_ID)

    assert result.status == RegistrationStatus.PENDING
    players.create.assert_not_awaited()
    event_id, player_id, fresh, user_id = players.rejoin.await_args.args
    assert (event_id, player_id, user_id) == (EVENT_ID, PLAYER_ID, USER_ID)
    assert fresh.account_id == MAIN_ID and fresh.display_name == "Thunder Crab"


@pytest.mark.parametrize("current", [RegistrationStatus.PENDING, RegistrationStatus.APPROVED])
async def test_active_registration_still_blocks_a_new_request(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
    current: RegistrationStatus,
) -> None:
    service, players, _, _ = repositories
    players.get_for_user.return_value = registration(current)
    with pytest.raises(ConflictError, match="Already registered"):
        await service.create(EVENT_ID, join(), USER_ID)
    players.rejoin.assert_not_awaited()


async def test_lost_rejoin_race_returns_conflict(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, _, _ = repositories
    players.get_for_user.return_value = registration(RegistrationStatus.REMOVED)
    players.rejoin.return_value = None
    with pytest.raises(ConflictError, match="Registration already exists"):
        await service.create(EVENT_ID, join(), USER_ID)


async def test_closed_draft_refuses_new_players(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    """085: an admin can close registrations while the event is still a draft."""
    service, players, _, events = repositories
    events.get.return_value = {"status": EventStatus.DRAFT, "registration_open": False}
    with pytest.raises(ConflictError, match="isn't taking new players"):
        await service.create(EVENT_ID, join(), USER_ID)
    players.create.assert_not_awaited()


async def test_removed_player_cannot_join_a_closed_event(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, _, events = repositories
    events.get.return_value = {"status": EventStatus.ACTIVE, "late_join": False}
    players.get_for_user.return_value = registration(RegistrationStatus.REMOVED)
    with pytest.raises(ConflictError):
        await service.create(EVENT_ID, join(), USER_ID)
    players.rejoin.assert_not_awaited()


async def test_assignment_rejects_team_from_another_event(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, teams, _ = repositories
    teams.get.return_value = None
    with pytest.raises(NotFoundError, match="Team"):
        await service.update(EVENT_ID, PLAYER_ID, PlayerUpdate(team_id=TEAM_ID))
    players.update.assert_not_awaited()


@pytest.mark.parametrize("current", [RegistrationStatus.PENDING, RegistrationStatus.REMOVED])
async def test_assignment_rejects_unapproved_registration(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock], current: RegistrationStatus
) -> None:
    service, players, _, _ = repositories
    players.update.return_value = None
    players.get.return_value = registration(current)
    with pytest.raises(ConflictError, match="Only approved"):
        await service.update(EVENT_ID, PLAYER_ID, PlayerUpdate(team_id=TEAM_ID))
    players.create.assert_not_awaited()


async def test_approval_and_removal_do_not_create_registration(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, _, _ = repositories
    players.approve.return_value = registration(RegistrationStatus.APPROVED)
    assert (await service.approve(EVENT_ID, PLAYER_ID)).team_id is None
    players.approve_all.return_value = 2
    assert await service.approve_all(EVENT_ID) == 2
    players.approve_all.assert_awaited_once_with(EVENT_ID)
    players.remove.return_value = registration(RegistrationStatus.REMOVED)
    assert (await service.remove(EVENT_ID, PLAYER_ID)).status == RegistrationStatus.REMOVED
    players.create.assert_not_awaited()


async def test_stale_approval_cannot_revive_removed_record(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, _, _ = repositories
    players.approve.return_value = None
    players.get.return_value = registration(RegistrationStatus.REMOVED)
    with pytest.raises(ConflictError, match="Only pending"):
        await service.approve(EVENT_ID, PLAYER_ID)


async def test_missing_cross_event_registration_rejected(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, _, _ = repositories
    players.get.return_value = None
    players.approve.return_value = players.remove.return_value = players.update.return_value = None
    for operation in [
        service.approve(EVENT_ID, PLAYER_ID),
        service.remove(EVENT_ID, PLAYER_ID),
        service.update(EVENT_ID, PLAYER_ID, PlayerUpdate(team_id=TEAM_ID)),
    ]:
        with pytest.raises(NotFoundError, match="Player"):
            await operation


async def test_selected_actions_report_changed_and_skipped(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, _, _ = repositories
    ids = [str(ObjectId()) for _ in range(3)]
    players.approve_selected.return_value = 2
    players.remove_selected.return_value = 3

    approved = await service.approve_selected(EVENT_ID, ids)
    removed = await service.remove_selected(EVENT_ID, ids)

    assert (approved.changed, approved.skipped) == (2, 1)
    assert (removed.changed, removed.skipped) == (3, 0)
    players.approve_selected.assert_awaited_once_with(EVENT_ID, ids)


@pytest.mark.parametrize("status", [EventStatus.FINISHED])
async def test_selected_actions_require_draft_event(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock], status: EventStatus
) -> None:
    service, players, _, events = repositories
    events.get.return_value = {"status": status}
    with pytest.raises(ConflictError):
        await service.approve_selected(EVENT_ID, [PLAYER_ID])
    with pytest.raises(ConflictError):
        await service.remove_selected(EVENT_ID, [PLAYER_ID])
    players.approve_selected.assert_not_awaited()
    players.remove_selected.assert_not_awaited()


async def test_unassigned_group_with_team_filter_is_empty_without_query(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, teams, _ = repositories
    teams.get.return_value = {"_id": ObjectId()}
    players.counts.return_value = {"pending": 1, "unassigned": 2, "assigned": 3}
    result = await service.list(
        EVENT_ID, PlayerListQuery(group="unassigned", team_id=str(ObjectId()))
    )
    assert result.items == [] and result.total == 0
    assert result.counts.unassigned == 2
    players.page.assert_not_awaited()


async def test_list_exposes_the_discord_username(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, _, _ = repositories
    players.page.return_value = ([{**registration(), "discord_username": "crabby"}], 1)
    players.counts.return_value = {"pending": 1, "unassigned": 0, "assigned": 0}
    result = await service.list(EVENT_ID, PlayerListQuery())
    assert result.items[0].discord_username == "crabby"


@pytest.mark.parametrize(
    ("payload", "message"),
    [
        (lambda: join(account_id=str(ObjectId())), "Choose an account"),
        (lambda: join(account_id=GHOST_ID), "Wise Old Man"),
        (lambda: join(teammates=[USER_ID]), "yourself"),
        (lambda: join(teammates=[str(ObjectId())]), "teammate not found"),
    ],
)
async def test_join_requires_own_wom_account_and_real_teammates(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
    payload: object,
    message: str,
) -> None:
    service, players, _, _ = repositories
    with pytest.raises(DomainValidationError, match=message):
        await service.create(EVENT_ID, payload(), USER_ID)  # type: ignore[operator]
    players.create.assert_not_awaited()


def test_join_request_requires_agreements_and_at_most_three_teammates() -> None:
    base = join().model_dump()
    with pytest.raises(ValidationError):
        JoinRequest.model_validate({**base, "accept_team": False})
    with pytest.raises(ValidationError):
        JoinRequest.model_validate({**base, "teammate_ids": [str(ObjectId()) for _ in range(4)]})
    with pytest.raises(ValidationError, match="only once"):
        JoinRequest.model_validate({**base, "teammate_ids": [FRIEND_ID, FRIEND_ID]})
    with pytest.raises(ValidationError, match="Extra inputs"):
        JoinRequest.model_validate({**base, "team_id": TEAM_ID})


ADMIN_ID = ObjectId()


def participation(role: str | None, status: str = "pending", admin: str | None = None):  # type: ignore[no-untyped-def]
    return ParticipationUpdate(role=role, buy_in_status=status, buy_in_admin_id=admin)  # type: ignore[arg-type]


@pytest.fixture
def participants(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> tuple[PlayerService, AsyncMock]:
    service, players, _, _ = repositories
    service._administration.administrators.return_value = [{"_id": ADMIN_ID}]  # type: ignore[attr-defined]
    players.get.return_value = {
        **registration(RegistrationStatus.APPROVED),
        "team_id": ObjectId(TEAM_ID),
    }
    players.set_participation.return_value = registration(RegistrationStatus.APPROVED)
    return service, players


async def test_captain_needs_approval_and_a_team_and_is_unique(
    participants: tuple[PlayerService, AsyncMock],
) -> None:
    service, players = participants
    await service.update_participation(EVENT_ID, PLAYER_ID, participation("captain"))
    assert players.set_participation.await_args.kwargs["team_id"] == ObjectId(TEAM_ID)

    players.set_participation.side_effect = CaptainTakenError
    with pytest.raises(ConflictError, match="already has a captain"):
        await service.update_participation(EVENT_ID, PLAYER_ID, participation("captain"))

    players.get.return_value = registration(RegistrationStatus.APPROVED)
    with pytest.raises(ConflictError, match="Assign a team"):
        await service.update_participation(EVENT_ID, PLAYER_ID, participation("captain"))
    players.get.return_value = registration(RegistrationStatus.PENDING)
    with pytest.raises(ConflictError, match="Only approved"):
        await service.update_participation(EVENT_ID, PLAYER_ID, participation("reviewer"))


async def test_reviewer_needs_no_team(
    participants: tuple[PlayerService, AsyncMock],
) -> None:
    """079 FR-001: reviewers can be chosen before the draft."""
    service, players = participants
    players.set_participation.side_effect = None
    players.get.return_value = registration(RegistrationStatus.APPROVED)
    await service.update_participation(EVENT_ID, PLAYER_ID, participation("reviewer"))
    kwargs = players.set_participation.await_args.kwargs
    assert kwargs["role"] == ParticipantRole.REVIEWER
    assert kwargs["team_id"] is None


async def test_approval_can_make_a_reviewer_but_not_a_captain(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    """079 FR-002 / BR-001."""
    service, players, _, _ = repositories
    players.approve.return_value = {
        **registration(RegistrationStatus.APPROVED),
        "role": ParticipantRole.REVIEWER,
    }
    response = await service.approve(EVENT_ID, PLAYER_ID, ParticipantRole.REVIEWER)
    assert response.role == ParticipantRole.REVIEWER
    players.approve.assert_awaited_once_with(EVENT_ID, PLAYER_ID, ParticipantRole.REVIEWER)

    players.approve.reset_mock()
    with pytest.raises(ConflictError, match="Assign a team"):
        await service.approve(EVENT_ID, PLAYER_ID, ParticipantRole.CAPTAIN)
    players.approve.assert_not_awaited()


def test_instructor_is_no_longer_a_role() -> None:
    with pytest.raises(ValidationError):
        participation("instructor")


async def test_paid_buy_in_records_a_current_administrator(
    participants: tuple[PlayerService, AsyncMock],
) -> None:
    service, players = participants
    await service.update_participation(
        EVENT_ID, PLAYER_ID, participation(None, "paid", str(ADMIN_ID))
    )
    buy_in = players.set_participation.await_args.kwargs["buy_in"]
    assert buy_in["status"] == "paid" and buy_in["admin_id"] == ADMIN_ID

    with pytest.raises(DomainValidationError, match="current administrator"):
        await service.update_participation(
            EVENT_ID, PLAYER_ID, participation(None, "paid", str(ObjectId()))
        )


async def test_admins_mark_the_bosses_a_player_does(
    participants: tuple[PlayerService, AsyncMock],
) -> None:
    """084 FR-001: stored on the registration; repeats dropped; omitted keeps the stored list."""
    service, players = participants
    payload = ParticipationUpdate(
        role=None,
        buy_in_status=BuyInStatus.PENDING,
        bosses=["theatre_of_blood", "maggot_king", "theatre_of_blood"],
    )
    await service.update_participation(EVENT_ID, PLAYER_ID, payload)
    assert players.set_participation.await_args.kwargs["bosses"] == [
        "theatre_of_blood",
        "maggot_king",
    ]
    await service.update_participation(EVENT_ID, PLAYER_ID, participation(None))
    assert players.set_participation.await_args.kwargs["bosses"] is None
    with pytest.raises(ValidationError):
        ParticipationUpdate(role=None, buy_in_status=BuyInStatus.PENDING, bosses=["zulrah"])


def test_registration_carries_its_bosses() -> None:
    document = {**registration(), "bosses": ["alchemical_hydra", "retired_boss"]}
    assert to_player_response(document).bosses == ["alchemical_hydra"]  # type: ignore[arg-type]


async def test_unchanged_buy_in_is_not_rewritten(
    participants: tuple[PlayerService, AsyncMock],
) -> None:
    service, players = participants
    await service.update_participation(EVENT_ID, PLAYER_ID, participation("reviewer"))
    assert players.set_participation.await_args.kwargs["buy_in"] is None


async def test_participation_requires_a_draft_event_and_a_consistent_buy_in(
    participants: tuple[PlayerService, AsyncMock],
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players = participants
    repositories[3].get.return_value = {"status": EventStatus.FINISHED}
    with pytest.raises(ConflictError, match="Only draft"):
        await service.update_participation(EVENT_ID, PLAYER_ID, participation(None))
    players.set_participation.assert_not_awaited()
    with pytest.raises(ValidationError, match="who received"):
        participation(None, "paid")
    with pytest.raises(ValidationError, match="Only paid"):
        participation(None, "pending", str(ADMIN_ID))


def test_roster_entry_names_teammates_by_main_rsn_or_discord() -> None:
    mate, friend = ObjectId(), ObjectId()
    document = {
        **registration(RegistrationStatus.APPROVED),
        "role": "captain",
        "boss_kc_total": 17950,
        "ehb_total": 845.2,
        "account_count": 3,
        "timezone": "Europe/Berlin",
        "teammate_ids": [mate, friend],
        "mate_users": [{"_id": mate, "username": "iris.btw"}, {"_id": friend, "username": "mo"}],
        "mate_profiles": [{"_id": mate, "accounts": [{"rsn": "Ironman Iris", "is_main": True}]}],
        "buy_in_admin": [{"_id": ADMIN_ID, "username": "felps_"}],
        "account_id": "alt-1",
        "profile_accounts": [
            {
                "id": "alt-1",
                "rsn": "Iris Alt",
                "is_main": False,
                "wom_status": "found",
                "skills": {"slayer": 95, "agility": 87},
            },
            {
                "id": "main-1",
                "rsn": "Ironman Iris",
                "is_main": True,
                "wom_status": "found",
                "combat": dict.fromkeys(
                    ("attack", "strength", "defence", "hitpoints", "ranged", "prayer", "magic"),
                    99,
                ),
            },
        ],
    }

    entry = to_roster_entry(document)  # type: ignore[arg-type]

    assert entry.teammates == ["Ironman Iris", "mo"]
    assert entry.alt_count == 2 and entry.ehb_total == 845.2 and entry.role == "captain"
    assert entry.buy_in_admin_name == "felps_"
    assert [account.rsn for account in entry.accounts] == ["Ironman Iris", "Iris Alt"]
    assert entry.accounts[0].combat_level == 126
    assert entry.account is not None and entry.account.rsn == "Iris Alt"
    # The skill filter (032) reads the bingo account's levels; old accounts have none yet.
    assert entry.account.skills == {"slayer": 95, "agility": 87}
    assert entry.accounts[0].skills is None


async def test_events_without_a_buy_in_hide_the_buy_in_status(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, _, events = repositories
    players.get_for_user.return_value = registration()

    events.get.return_value = {"status": EventStatus.DRAFT, "buy_in": None}
    assert (await service.own_registration(EVENT_ID, USER_ID)).buy_in_status is None  # type: ignore[union-attr]

    events.get.return_value = {"status": EventStatus.DRAFT, "buy_in": "5M gp"}
    assert (await service.own_registration(EVENT_ID, USER_ID)).buy_in_status == "pending"  # type: ignore[union-attr]


async def test_several_players_are_assigned_to_one_team(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    """038: changed players count; those already in the team aren't counted as skipped."""
    service, players, teams, events = repositories
    teams.get.return_value = {"_id": ObjectId(TEAM_ID)}
    players.assign_selected.return_value = (2, 1)
    ids = [str(ObjectId()) for _ in range(4)]

    result = await service.assign_selected(EVENT_ID, ids, TEAM_ID)

    assert (result.changed, result.skipped) == (2, 1)
    players.assign_selected.assert_awaited_once_with(
        EVENT_ID, ids, TEAM_ID, only_without_team=False
    )

    events.get.return_value = {"status": EventStatus.ACTIVE}
    await service.assign_selected(EVENT_ID, ids, TEAM_ID)
    assert players.assign_selected.await_args.kwargs == {"only_without_team": True}

    teams.get.return_value = None
    with pytest.raises(NotFoundError, match="Team"):
        await service.assign_selected(EVENT_ID, ids, TEAM_ID)


async def test_bot_roster_maps_discord_team_and_role_sorted_by_team(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, teams, _ = repositories
    crabs, whales = ObjectId(), ObjectId()
    teams.list.return_value = [{"_id": whales, "name": "Whales"}, {"_id": crabs, "name": "crabs"}]
    players.approved_with_discord.return_value = [
        {"display_name": "Loner", "team_id": None, "discord_id": "1", "discord_username": "aa"},
        {"display_name": "Big", "team_id": whales, "discord_id": "2", "discord_username": "zz"},
        {
            "display_name": "Cap",
            "team_id": crabs,
            "role": "captain",
            "discord_id": "3",
            "discord_username": "Mm",
        },
        {"display_name": "Two", "team_id": crabs, "discord_id": "4", "discord_username": "bb"},
    ]

    result = await service.bot_roster(EVENT_ID)

    assert [entry.rsn for entry in result.items] == ["Two", "Cap", "Big", "Loner"]
    captain = result.items[1]
    assert captain.model_dump() == {
        "discord_id": "3",
        "discord_username": "Mm",
        "rsn": "Cap",
        "team_id": str(crabs),
        "team_name": "crabs",
        "role": "captain",
    }
    assert result.items[3].team_id is None and result.items[3].team_name is None


async def test_bot_roster_of_unknown_event_is_not_found(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, _, events = repositories
    events.get.return_value = None
    with pytest.raises(NotFoundError):
        await service.bot_roster(EVENT_ID)
    players.approved_with_discord.assert_not_awaited()


async def test_admin_sets_and_clears_the_progression_tier(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, _, _ = repositories
    players.get.return_value = registration(RegistrationStatus.APPROVED)
    profiles = service._profiles  # type: ignore[attr-defined]
    admin_id = str(ObjectId())

    result = await service.set_tier(
        EVENT_ID, PLAYER_ID, TierOverrideRequest(tier=ProgressionTier.END), admin_id
    )

    assert result.tier is ProgressionTier.END and result.tier_overridden
    override = profiles.set_tier_override.await_args.args[1]
    assert profiles.set_tier_override.await_args.args[0] == USER_ID
    assert override["tier"] == "end" and override["admin_id"] == ObjectId(admin_id)

    cleared = await service.set_tier(EVENT_ID, PLAYER_ID, TierOverrideRequest(tier=None), admin_id)
    assert not cleared.tier_overridden
    profiles.set_tier_override.assert_awaited_with(USER_ID, None)


async def test_tier_needs_a_registration_with_a_profile(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, _, _ = repositories
    players.get.return_value = None
    with pytest.raises(NotFoundError):
        await service.set_tier(EVENT_ID, PLAYER_ID, TierOverrideRequest(tier=None), USER_ID)
    players.get.return_value = {**registration(), "user_id": None}
    with pytest.raises(ConflictError):
        await service.set_tier(EVENT_ID, PLAYER_ID, TierOverrideRequest(tier=None), USER_ID)


def test_roster_entry_carries_the_tier() -> None:
    document = {
        **registration(RegistrationStatus.APPROVED),
        "profile_accounts": [
            {"id": MAIN_ID, "rsn": "Main", "is_main": True, "wom_status": "found", "ehb": 700}
        ],
        "tier_override": None,
    }
    entry = to_roster_entry(document)  # type: ignore[arg-type]
    assert (entry.tier, entry.tier_suggested) == (ProgressionTier.END, ProgressionTier.END)


def test_roster_entry_carries_the_bingo_account_apart_from_the_totals() -> None:
    document = {
        **registration(RegistrationStatus.APPROVED),
        "ehb_total": 1152.8,
        "boss_kc_total": 23707,
        "account_ehb": 320.5,
        "account_boss_kc": 9000,
        "account_raids_kc": 400,
    }
    entry = to_roster_entry(document)  # type: ignore[arg-type]
    assert (entry.account_ehb, entry.account_boss_kc, entry.account_raids_kc) == (320.5, 9000, 400)
    assert (entry.ehb_total, entry.boss_kc_total) == (1152.8, 23707)


def draft(*moves: tuple[str, str | None, str | None]) -> DraftSave:
    return DraftSave(
        assignments=[
            DraftAssignment(player_id=player, from_team_id=source, team_id=target)
            for player, source, target in moves
        ]
    )


async def test_draft_save_applies_each_pick_and_reports_skipped_players(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, teams, _ = repositories
    teams.list.return_value = [{"_id": ObjectId(TEAM_ID)}]
    stale = str(ObjectId())
    players.apply_draft_move.side_effect = lambda _event, player, *_: player != stale

    result = await service.save_draft(
        EVENT_ID,
        draft((PLAYER_ID, None, TEAM_ID), (stale, None, TEAM_ID), (FRIEND_ID, TEAM_ID, None)),
    )

    assert (result.changed, result.skipped) == (2, [stale])
    players.apply_draft_move.assert_any_await(EVENT_ID, FRIEND_ID, TEAM_ID, None)


async def test_draft_save_needs_an_open_event_and_known_teams(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    service, players, teams, events = repositories
    teams.list.return_value = [{"_id": ObjectId(TEAM_ID)}]
    with pytest.raises(NotFoundError):
        await service.save_draft(EVENT_ID, draft((PLAYER_ID, None, str(ObjectId()))))
    events.get.return_value = {"status": EventStatus.FINISHED}
    with pytest.raises(ConflictError):
        await service.save_draft(EVENT_ID, draft((PLAYER_ID, None, TEAM_ID)))
    players.apply_draft_move.assert_not_awaited()


async def test_draft_save_during_the_event_only_places_players_without_a_team(
    repositories: tuple[PlayerService, AsyncMock, AsyncMock, AsyncMock],
) -> None:
    """076 revision 1 + 037: late joiners get a team; formed teams stay locked."""
    service, players, teams, events = repositories
    events.get.return_value = {"status": EventStatus.ACTIVE}
    teams.list.return_value = [{"_id": ObjectId(TEAM_ID)}]
    players.apply_draft_move.return_value = True
    moved = str(ObjectId())

    result = await service.save_draft(
        EVENT_ID, draft((PLAYER_ID, None, TEAM_ID), (moved, TEAM_ID, None))
    )

    assert (result.changed, result.skipped) == (1, [moved])
    players.apply_draft_move.assert_awaited_once_with(EVENT_ID, PLAYER_ID, None, TEAM_ID)


def test_a_player_appears_once_per_draft_save() -> None:
    with pytest.raises(ValidationError):
        draft((PLAYER_ID, None, TEAM_ID), (PLAYER_ID, TEAM_ID, None))
