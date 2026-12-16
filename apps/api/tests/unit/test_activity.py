"""Who is working on which tile (061), cleared on complete tiles (121), team table (122)."""

from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock

import pytest
from bson import ObjectId

from app.core.exceptions import AppException
from app.modules.activity.repository import ActivityRepository
from app.modules.activity.service import MARK_LIFETIME, ActivityService
from app.modules.auth.schemas import CurrentUser
from app.modules.events.repository import EventRepository
from app.modules.players.repository import PlayerRepository
from app.modules.scoring.service import ScoringService, TileStanding
from app.modules.teams.repository import TeamRepository

EVENT = ObjectId()
CRABS, BEARS = ObjectId(), ObjectId()
HAL, PETE, GONE = ObjectId(), ObjectId(), ObjectId()
USER = CurrentUser(id=str(ObjectId()), discord_id="1", username="Hal", is_admin=False)
NOW = datetime.now(UTC)


def member(player_id: ObjectId, team: ObjectId | None, name: str, **extra: Any) -> Any:
    return {
        "_id": player_id,
        "event_id": EVENT,
        "team_id": team,
        "display_name": name,
        "status": "approved",
        **extra,
    }


def mark(player_id: ObjectId, position: int, minutes_ago: int = 5) -> dict[str, Any]:
    since = NOW - timedelta(minutes=minutes_ago)
    return {
        "player_id": player_id,
        "position": position,
        "since": since,
        "expires_at": since + MARK_LIFETIME,
    }


@pytest.fixture
def deps() -> dict[str, Any]:
    activity = AsyncMock(spec=ActivityRepository)
    activity.for_team.return_value = [mark(PETE, 4, 30), mark(HAL, 4), mark(GONE, 7)]
    events = AsyncMock(spec=EventRepository)
    events.get.return_value = {"_id": EVENT, "status": "active"}
    players = AsyncMock(spec=PlayerRepository)
    players.get_for_user.return_value = member(HAL, CRABS, "Holy Hal")
    # Gone Gary moved to the Bears: his old mark no longer shows (BR-003).
    players.approved_with_team.return_value = [
        member(HAL, CRABS, "Holy Hal"),
        member(PETE, CRABS, "Prayer Pete"),
        member(GONE, BEARS, "Gone Gary"),
    ]
    teams = AsyncMock(spec=TeamRepository)
    teams.get.return_value = {"_id": CRABS, "event_id": EVENT, "name": "Crabs"}
    scoring = AsyncMock(spec=ScoringService)
    scoring.team_tiles.return_value = standings()
    service = ActivityService(activity, events, players, teams, scoring)
    return {
        "service": service,
        "activity": activity,
        "events": events,
        "players": players,
        "scoring": scoring,
        "teams": teams,
    }


def standings(*complete: int) -> dict[int, TileStanding]:
    return {
        position: TileStanding(
            position=position,
            name=f"Tile {position}",
            progress=3.0 if position in complete else 1.0,
            requirement=3.0,
            complete=position in complete,
        )
        for position in range(1, 10)
    }


async def test_team_sees_who_works_on_each_tile_with_you_first(deps: dict[str, Any]) -> None:
    response = await deps["service"].own_team(str(EVENT), USER)

    assert [tile.position for tile in response.tiles] == [4]
    names = [(worker.name, worker.is_you) for worker in response.tiles[0].players]
    assert names == [("Holy Hal", True), ("Prayer Pete", False)]
    deps["activity"].for_team.assert_awaited_once()
    assert deps["activity"].for_team.await_args.args[:2] == (EVENT, CRABS)


async def test_marking_lasts_seven_days_and_marking_again_renews_it(deps: dict[str, Any]) -> None:
    await deps["service"].start(str(EVENT), 4, USER)

    event_id, team_id, player_id, position, now, expires = deps["activity"].mark.await_args.args
    assert (event_id, team_id, player_id, position) == (EVENT, CRABS, HAL, 4)
    assert expires - now == timedelta(days=7)


async def test_stop_removes_only_the_players_own_mark(deps: dict[str, Any]) -> None:
    await deps["service"].stop(str(EVENT), 4, USER)

    deps["activity"].unmark.assert_awaited_once_with(EVENT, CRABS, HAL, 4)


async def test_tiles_outside_the_board_are_refused(deps: dict[str, Any]) -> None:
    with pytest.raises(AppException) as caught:
        await deps["service"].start(str(EVENT), 42, USER)
    assert caught.value.status_code == 404
    deps["activity"].mark.assert_not_awaited()


@pytest.mark.parametrize(
    "registration",
    [None, member(HAL, None, "Holy Hal"), member(HAL, CRABS, "Holy Hal", status="pending")],
)
async def test_only_players_on_a_team_mark_tiles(deps: dict[str, Any], registration: Any) -> None:
    deps["players"].get_for_user.return_value = registration
    with pytest.raises(AppException) as caught:
        await deps["service"].start(str(EVENT), 4, USER)
    assert caught.value.status_code == 403


async def test_marks_only_change_while_the_event_is_active(deps: dict[str, Any]) -> None:
    deps["events"].get.return_value = {"_id": EVENT, "status": "finished"}
    with pytest.raises(AppException) as caught:
        await deps["service"].start(str(EVENT), 4, USER)
    assert caught.value.status_code == 409


async def test_admins_read_any_team(deps: dict[str, Any]) -> None:
    response = await deps["service"].any_team(str(EVENT), str(CRABS))

    assert [worker.is_you for worker in response.tiles[0].players] == [False, False]


async def test_marks_on_a_completed_tile_are_deleted_and_hidden(deps: dict[str, Any]) -> None:
    deps["scoring"].team_tiles.return_value = standings(4)

    response = await deps["service"].own_team(str(EVENT), USER)

    assert response.tiles == []
    deps["activity"].clear.assert_awaited_once_with(EVENT, CRABS, [4])


async def test_nothing_is_cleared_while_no_marked_tile_is_complete(deps: dict[str, Any]) -> None:
    deps["scoring"].team_tiles.return_value = standings(2)

    await deps["service"].own_team(str(EVENT), USER)

    deps["activity"].clear.assert_not_awaited()


async def test_a_completed_tile_cant_be_marked(deps: dict[str, Any]) -> None:
    deps["scoring"].team_tiles.return_value = standings(4)

    with pytest.raises(AppException) as caught:
        await deps["service"].start(str(EVENT), 4, USER)

    assert caught.value.status_code == 409
    deps["activity"].mark.assert_not_awaited()


async def test_completion_is_read_for_the_players_own_team(deps: dict[str, Any]) -> None:
    await deps["service"].start(str(EVENT), 4, USER)

    deps["scoring"].team_tiles.assert_any_await(str(EVENT), str(CRABS))


def captain(registration: dict[str, Any]) -> dict[str, Any]:
    return {**registration, "role": "captain"}


async def test_the_captain_sees_every_member_with_their_tiles(deps: dict[str, Any]) -> None:
    deps["players"].get_for_user.return_value = captain(member(HAL, CRABS, "Holy Hal"))
    deps["players"].approved_with_team.return_value = [
        member(HAL, CRABS, "Holy Hal"),
        member(PETE, CRABS, "Prayer Pete"),
        member(ObjectId(), CRABS, "Alice Idle"),
    ]
    deps["activity"].for_team.return_value = [mark(PETE, 4, 30), mark(HAL, 4), mark(PETE, 7, 90)]

    summary = await deps["service"].own_summary(str(EVENT), USER)

    assert summary.team_name == "Crabs"
    rows = [(row.name, [tile.name for tile in row.tiles]) for row in summary.members]
    assert rows == [
        ("Prayer Pete", ["Tile 4", "Tile 7"]),
        ("Holy Hal", ["Tile 4"]),
        ("Alice Idle", []),
    ]
    pete, _hal, idle = summary.members
    assert pete.since == NOW - timedelta(minutes=90)
    assert (pete.tiles[0].progress, pete.tiles[0].requirement) == (1.0, 3.0)
    assert idle.since is None


@pytest.mark.parametrize("role", [None, "reviewer"])
async def test_only_the_captain_sees_the_team_table(deps: dict[str, Any], role: Any) -> None:
    deps["players"].get_for_user.return_value = member(HAL, CRABS, "Holy Hal", role=role)

    with pytest.raises(AppException) as caught:
        await deps["service"].own_summary(str(EVENT), USER)

    assert caught.value.status_code == 403


async def test_admins_see_any_teams_table(deps: dict[str, Any]) -> None:
    summary = await deps["service"].team_summary(str(EVENT), str(CRABS))

    assert [row.name for row in summary.members] == ["Holy Hal", "Prayer Pete"]
    deps["teams"].get.assert_awaited_with(str(EVENT), str(CRABS))
