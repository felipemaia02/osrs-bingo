from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from bson import ObjectId

from app.core.exceptions import AppException, ConflictError, DomainValidationError
from app.modules.auth.schemas import CurrentUser
from app.modules.events.repository import EventRepository
from app.modules.events.schemas import EventStatus
from app.modules.players.repository import PlayerRepository
from app.modules.teams.repository import TeamRepository
from app.modules.teams.schemas import TeamCreate, TeamUpdate
from app.modules.teams.service import TeamService

ADMIN = CurrentUser(id=str(ObjectId()), discord_id="1", username="felps_", is_admin=True)
PLAYER = CurrentUser(id=str(ObjectId()), discord_id="2", username="iris", is_admin=False)


def draft_event() -> dict[str, object]:
    return {"_id": ObjectId(), "status": EventStatus.DRAFT}


async def test_team_creation_rejects_emblem_when_flag_is_disabled() -> None:
    teams = AsyncMock(spec=TeamRepository)
    players = AsyncMock(spec=PlayerRepository)
    events = AsyncMock(spec=EventRepository)
    events.get.return_value = draft_event()
    service = TeamService(teams, players, events, SimpleNamespace(team_emblems_enabled=False))

    with pytest.raises(DomainValidationError, match="emblems are disabled"):
        await service.create(
            str(ObjectId()),
            TeamCreate(name="Thunder Crabs", emblem_url="https://example.com/a.png"),
        )

    teams.create.assert_not_awaited()


async def test_team_creation_requires_draft_event() -> None:
    teams = AsyncMock(spec=TeamRepository)
    players = AsyncMock(spec=PlayerRepository)
    events = AsyncMock(spec=EventRepository)
    events.get.return_value = {"_id": ObjectId(), "status": EventStatus.ACTIVE}
    service = TeamService(teams, players, events, SimpleNamespace(team_emblems_enabled=False))

    with pytest.raises(ConflictError, match="Only draft"):
        await service.create(str(ObjectId()), TeamCreate(name="Thunder Crabs"))


async def test_team_creation_reports_normalized_name_conflict() -> None:
    teams = AsyncMock(spec=TeamRepository)
    players = AsyncMock(spec=PlayerRepository)
    events = AsyncMock(spec=EventRepository)
    events.get.return_value = draft_event()
    teams.create.return_value = None
    service = TeamService(teams, players, events, SimpleNamespace(team_emblems_enabled=False))

    with pytest.raises(ConflictError, match="already exists"):
        await service.create(str(ObjectId()), TeamCreate(name="Thunder Crabs"))


async def test_balance_compares_each_team_with_the_average() -> None:
    sara, zam, guthix = ObjectId(), ObjectId(), ObjectId()
    teams = AsyncMock(spec=TeamRepository)
    teams.list.return_value = [
        {"_id": team_id, "name": name, "color": None}
        for team_id, name in [(sara, "Saradomin"), (zam, "Zamorak"), (guthix, "Guthix")]
    ]
    players = AsyncMock(spec=PlayerRepository)
    players.team_experience.return_value = [
        {
            "_id": sara,
            "player_count": 6,
            "boss_kc_total": 67605,
            "ehb_total": 1100.0,
            "captains": ["felps_"],
        },
        {
            "_id": zam,
            "player_count": 6,
            "boss_kc_total": 64150,
            "ehb_total": 1000.0,
            "captains": [],
        },
        {
            "_id": guthix,
            "player_count": 5,
            "boss_kc_total": 43600,
            "ehb_total": 700.0,
            "captains": [],
        },
    ]
    events = AsyncMock(spec=EventRepository)
    events.get.return_value = draft_event()
    service = TeamService(teams, players, events, SimpleNamespace(team_emblems_enabled=False))

    balance = await service.balance(str(ObjectId()))

    assert balance.average_ehb == 933.33
    rows = [
        (t.name, t.ehb_vs_average, t.balanced, t.players_short, t.captain) for t in balance.teams
    ]
    assert rows == [
        ("Saradomin", 18, False, 0, "felps_"),
        ("Zamorak", 7, True, 0, None),
        ("Guthix", -25, False, 1, None),
    ]


async def test_balance_of_teams_without_players_is_zero() -> None:
    teams = AsyncMock(spec=TeamRepository)
    teams.list.return_value = [{"_id": ObjectId(), "name": "Empty", "color": None}]
    players = AsyncMock(spec=PlayerRepository)
    players.team_experience.return_value = []
    events = AsyncMock(spec=EventRepository)
    events.get.return_value = draft_event()
    service = TeamService(teams, players, events, SimpleNamespace(team_emblems_enabled=False))

    balance = await service.balance(str(ObjectId()))

    assert balance.average_ehb == 0
    assert balance.teams[0].ehb_vs_average == 0 and balance.teams[0].balanced


async def test_draft_preview_lists_captains_and_players_without_a_team() -> None:
    sara, guthix = ObjectId(), ObjectId()
    now = datetime.now(UTC)
    teams = AsyncMock(spec=TeamRepository)
    teams.list.return_value = [
        {"_id": sara, "name": "Saradomin", "color": "#2F5592"},
        {"_id": guthix, "name": "Guthix", "color": None},
    ]
    players = AsyncMock(spec=PlayerRepository)
    players.captains.return_value = [
        {"team_id": sara, "display_name": "felps_", "ehb_total": 1229.1},
    ]

    def registration(name: str, team: ObjectId | None) -> dict[str, object]:
        return {
            "_id": ObjectId(),
            "event_id": ObjectId(),
            "team_id": team,
            "status": "approved",
            "display_name": name,
            "normalized_display_name": name.lower(),
            "ehb_total": 845.2,
            "created_at": now,
            "updated_at": now,
        }

    async def page(*_: object, assigned: bool, **__: object) -> tuple[list[object], int]:
        rows = (
            [registration("Sara Sam", sara)] if assigned else [registration("Ironman Iris", None)]
        )
        return rows, len(rows)

    players.page.side_effect = page
    events = AsyncMock(spec=EventRepository)
    events.get.return_value = draft_event()
    service = TeamService(teams, players, events, SimpleNamespace(team_emblems_enabled=False))

    preview = await service.draft_preview(str(ObjectId()), ADMIN)

    assert [(c.team_name, c.captain, c.captain_ehb) for c in preview.captains] == [
        ("Saradomin", "felps_", 1229.1),
        ("Guthix", None, None),
    ]
    assert [p.display_name for p in preview.players] == ["Ironman Iris"]
    # Feature 049: players already on a team feed the pinned rosters.
    assert [(m.display_name, m.team_id) for m in preview.members] == [("Sara Sam", str(sara))]
    queries = [call.kwargs for call in players.page.await_args_list]
    assert {(q["status"], q["assigned"]) for q in queries} == {
        ("approved", False),
        ("approved", True),
    }


def _preview_service(registration: dict[str, object] | None) -> TeamService:
    now = datetime.now(UTC)
    teams = AsyncMock(spec=TeamRepository)
    teams.list.return_value = []
    players = AsyncMock(spec=PlayerRepository)
    players.captains.return_value = []
    players.get_for_user.return_value = registration
    row = {
        "_id": ObjectId(),
        "event_id": ObjectId(),
        "team_id": None,
        "status": "approved",
        "display_name": "Iris",
        "discord_username": "iris#1",
        "created_at": now,
        "updated_at": now,
    }

    async def page(*_: object, assigned: bool, **__: object) -> tuple[list[object], int]:
        return ([] if assigned else [row]), 1

    players.page.side_effect = page
    events = AsyncMock(spec=EventRepository)
    events.get.return_value = draft_event()
    return TeamService(teams, players, events, SimpleNamespace(team_emblems_enabled=False))


async def test_captains_see_the_draft_without_contacts() -> None:
    service = _preview_service({"status": "approved", "role": "captain"})

    preview = await service.draft_preview(str(ObjectId()), PLAYER)

    assert [(p.display_name, p.discord_username) for p in preview.players] == [("Iris", None)]
    admin_view = await _preview_service(None).draft_preview(str(ObjectId()), ADMIN)
    assert admin_view.players[0].discord_username == "iris#1"


@pytest.mark.parametrize(
    "registration",
    [None, {"status": "approved", "role": None}, {"status": "pending", "role": "captain"}],
)
async def test_other_players_cannot_see_the_draft(registration: dict[str, object] | None) -> None:
    with pytest.raises(AppException) as error:
        await _preview_service(registration).draft_preview(str(ObjectId()), PLAYER)
    assert error.value.status_code == 403


def _update_service(
    status: EventStatus, *, emblems: bool = False
) -> tuple[TeamService, AsyncMock, dict[str, object]]:
    now = datetime.now(UTC)
    team: dict[str, object] = {
        "_id": ObjectId(),
        "event_id": ObjectId(),
        "name": "Crabs",
        "color": "#2F5592",
        "emblem_url": "https://example.com/a.png",
        "created_at": now,
        "updated_at": now,
    }
    teams = AsyncMock(spec=TeamRepository)
    teams.get.return_value = team
    teams.update.return_value = {**team, "name": "Lobsters"}
    events = AsyncMock(spec=EventRepository)
    events.get.return_value = {"_id": team["event_id"], "status": status}
    settings = SimpleNamespace(team_emblems_enabled=emblems)
    return TeamService(teams, AsyncMock(spec=PlayerRepository), events, settings), teams, team


@pytest.mark.parametrize("status", [EventStatus.DRAFT, EventStatus.ACTIVE])
async def test_a_team_is_renamed_in_draft_and_during_the_event(status: EventStatus) -> None:
    service, _, team = _update_service(status)

    renamed = await service.update(
        str(team["event_id"]), str(team["_id"]), TeamUpdate(name="Lobsters", color="#2F5592")
    )

    assert renamed.name == "Lobsters"


@pytest.mark.parametrize(
    "payload",
    [
        TeamUpdate(name="Crabs", color="#000000", emblem_url="https://example.com/a.png"),
        TeamUpdate(name="Crabs", color="#2F5592", emblem_url="https://example.com/b.png"),
    ],
)
async def test_only_the_name_changes_during_the_event(payload: TeamUpdate) -> None:
    service, teams, team = _update_service(EventStatus.ACTIVE, emblems=True)

    with pytest.raises(ConflictError, match="Only the team name"):
        await service.update(str(team["event_id"]), str(team["_id"]), payload)

    teams.update.assert_not_awaited()


async def test_a_name_taken_by_another_team_is_refused_during_the_event() -> None:
    service, teams, team = _update_service(EventStatus.ACTIVE)
    teams.update.return_value = None

    with pytest.raises(ConflictError, match="already exists"):
        await service.update(
            str(team["event_id"]), str(team["_id"]), TeamUpdate(name="Zamorak", color="#2F5592")
        )


async def test_teams_of_a_finished_event_are_read_only() -> None:
    service, teams, team = _update_service(EventStatus.FINISHED)

    with pytest.raises(ConflictError, match="Only draft"):
        await service.update(
            str(team["event_id"]), str(team["_id"]), TeamUpdate(name="Lobsters", color="#2F5592")
        )

    teams.update.assert_not_awaited()
