from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock

import pytest
from bson import ObjectId

from app.core.exceptions import AppException, NotFoundError
from app.modules.auth.schemas import CurrentUser
from app.modules.boards.repository import BoardRepository
from app.modules.events.repository import EventRepository
from app.modules.players.repository import PlayerRepository
from app.modules.profiles.repository import ProfileRepository
from app.modules.scoring.adjustment_repository import AdjustmentRepository
from app.modules.scoring.schemas import ProgressAdjustmentCreate
from app.modules.scoring.service import ScoringService
from app.modules.submissions.repository import SubmissionRepository
from app.modules.teams.repository import TeamRepository

EVENT_ID = ObjectId()
SA, ZA, GU = ObjectId(), ObjectId(), ObjectId()
HAL, PETE, GONE = ObjectId(), ObjectId(), ObjectId()
USER = CurrentUser(id=str(ObjectId()), discord_id="1", username="Hal", is_admin=False)


def board() -> dict[str, Any]:
    # 3x3 board, every tile worth 10 with requirement 2.
    return {
        "rows": 3,
        "columns": 3,
        "row_bonus": 25,
        "column_bonus": 30,
        "positions": [
            {
                "position": (row - 1) * 3 + column,
                "row": row,
                "column": column,
                "card": {
                    "name": f"Tile {(row - 1) * 3 + column}",
                    "tile_score": 10,
                    "completion_requirement": 2,
                    "drops": [
                        {"key": "unique", "name": "Unique", "progress_weight": 1},
                        {"key": "rare", "name": "Rare", "progress_weight": 2},
                    ],
                },
            }
            for row in range(1, 4)
            for column in range(1, 4)
        ],
    }


def accepted(team: ObjectId, player: ObjectId, position: int, weight: float = 1) -> dict[str, Any]:
    return {
        "_id": ObjectId(),
        "team_id": team,
        "player_id": player,
        "position": position,
        # The board card decides the weight (036): "rare" is worth 2, "unique" 1.
        "drop_key": "rare" if weight == 2 else "unique",
        "drop_name": "Rare" if weight == 2 else "Unique",
        "progress_weight": weight,
        "quantity": 1,
    }


def player(key: ObjectId, team: ObjectId | None, name: str, status: str = "approved") -> Any:
    return {"_id": key, "team_id": team, "display_name": name, "status": status}


@pytest.fixture
def deps() -> dict[str, Any]:
    events = AsyncMock(spec=EventRepository)
    events.get.return_value = {
        "_id": EVENT_ID,
        "name": "Autumn",
        "status": "active",
        "start_at": datetime.now(UTC),
        "end_at": datetime.now(UTC),
    }
    boards = AsyncMock(spec=BoardRepository)
    boards.get_by_event.return_value = board()
    teams = AsyncMock(spec=TeamRepository)
    team_docs = [
        {"_id": SA, "name": "Saradomin", "color": "#2F5592"},
        {"_id": ZA, "name": "Zamorak", "color": None},
        {"_id": GU, "name": "Guthix", "color": None},
    ]
    teams.list.return_value = team_docs
    teams.get.return_value = team_docs[0]
    players = AsyncMock(spec=PlayerRepository)
    players.get_for_user.return_value = player(HAL, SA, "Holy Hal")
    players.list_assigned.return_value = [
        player(HAL, SA, "Holy Hal"),
        player(PETE, ZA, "Prayer Pete"),
    ]
    players.get_many.return_value = {GONE: player(GONE, None, "Gone Gary", "removed")}
    submissions = AsyncMock(spec=SubmissionRepository)
    # Saradomin completes row 1 (3 tiles); Zamorak completes tile 1 only; a removed
    # player's accepted drop still counts for the team stored on it (Guthix).
    submissions.accepted_drops.return_value = [
        *(accepted(SA, HAL, position, 2) for position in (1, 2, 3)),
        accepted(ZA, PETE, 1, 1),
        accepted(ZA, PETE, 1, 1),
        accepted(GU, GONE, 5, 1),
    ]
    submissions.pending_by_team.return_value = {}
    adjustments = AsyncMock(spec=AdjustmentRepository)
    adjustments.active.return_value = []
    profiles = AsyncMock(spec=ProfileRepository)
    profiles.showcase.return_value = {}
    service = ScoringService(events, boards, teams, players, submissions, adjustments, profiles)
    return {
        "service": service,
        "events": events,
        "players": players,
        "boards": boards,
        "adjustments": adjustments,
        "profiles": profiles,
    }


async def test_player_sees_their_own_team_progress(deps: dict[str, Any]) -> None:
    score = await deps["service"].own_team(str(EVENT_ID), USER)

    assert score.team_name == "Saradomin"
    assert (score.completed_tiles, score.tile_points, score.completed_rows) == (3, 30, [1])
    assert (score.row_points, score.column_points, score.total) == (25, 0, 55)
    first = score.tiles[0]
    assert (first.progress, first.requirement, first.complete, first.points) == (2, 2, True, 10)
    assert first.drops[0].count == 1 and first.drops[0].progress == 2
    assert score.tile_count == 9 and score.row_bonus == 25


@pytest.mark.parametrize(
    ("registration", "status_code"),
    [(None, 403), (player(HAL, None, "Holy Hal"), 403), (player(HAL, SA, "x", "pending"), 403)],
)
async def test_only_players_on_a_team_have_a_team_score(
    deps: dict[str, Any], registration: Any, status_code: int
) -> None:
    deps["players"].get_for_user.return_value = registration
    with pytest.raises(AppException) as error:
        await deps["service"].own_team(str(EVENT_ID), USER)
    assert error.value.status_code == status_code


async def test_draft_events_have_no_player_score(deps: dict[str, Any]) -> None:
    deps["events"].get.return_value = {**deps["events"].get.return_value, "status": "draft"}
    with pytest.raises(AppException, match="once the event is active"):
        await deps["service"].own_team(str(EVENT_ID), USER)


async def test_ranking_orders_teams_with_ties_and_lists_contributions(
    deps: dict[str, Any],
) -> None:
    deps["service"]._submissions.pending_by_team.return_value = {str(ZA): 3}
    result = await deps["service"].ranking(str(EVENT_ID))
    # Pending reviews per team (feature 077).
    assert [team.pending_submissions for team in result.teams] == [0, 3, 0]

    rows = [(team.team_name, team.position, team.tied, team.total) for team in result.teams]
    assert rows == [("Saradomin", 1, False, 55), ("Zamorak", 2, False, 10), ("Guthix", 3, False, 0)]
    assert result.teams[0].member_count == 1 and result.teams[2].member_count == 0
    contributions = {row.display_name: row.contribution for row in result.players}
    # Hal: 3 drops of weight 2 on requirement-2 tiles worth 10 = 30.
    assert contributions == {"Holy Hal": 30.0, "Prayer Pete": 10.0, "Gone Gary": 5.0}
    assert (result.rows, result.columns) == (3, 3) and result.column_bonus == 30


async def test_equal_totals_share_the_position(deps: dict[str, Any]) -> None:
    deps["service"]._submissions.accepted_drops.return_value = []
    result = await deps["service"].ranking(str(EVENT_ID))
    assert {(team.position, team.tied) for team in result.teams} == {(1, True)}


async def test_live_card_fixes_rescore_accepted_drops_with_the_new_weights(
    deps: dict[str, Any],
) -> None:
    """036: the square's current card decides weights; removed drops stop counting."""
    fixed = board()
    first = fixed["positions"][0]["card"]
    first["drops"] = [{"key": "rare", "name": "Rare", "progress_weight": 1}]  # was 2; no "unique"
    deps["service"]._boards.get_by_event.return_value = fixed

    score = await deps["service"].own_team(str(EVENT_ID), USER)

    assert score.tiles[0].progress == 1 and not score.tiles[0].complete
    ranking = await deps["service"].ranking(str(EVENT_ID))
    zamorak = next(team for team in ranking.teams if team.team_name == "Zamorak")
    assert zamorak.total == 0  # its two "unique" drops on tile 1 no longer count


# --- Team home (feature 050) ---

ACCEPTED_AT = datetime(2026, 11, 1, 12, tzinfo=UTC)


def roster_row(key: ObjectId, name: str, role: str | None = None) -> dict[str, Any]:
    now = datetime.now(UTC)
    return {
        "_id": key,
        "event_id": EVENT_ID,
        "user_id": ObjectId(),
        "display_name": name,
        "status": "approved",
        "team_id": SA,
        "role": role,
        "discord_username": name.lower(),
        "timezone": "Europe/London",
        "activity": "one_to_three_h",
        "created_at": now,
        "updated_at": now,
    }


def recent(drop: dict[str, Any], reviewed: datetime) -> dict[str, Any]:
    """The team page's view of an accepted drop: same submission, more fields."""
    return {
        "_id": drop["_id"],
        "player_id": drop["player_id"],
        "position": drop["position"],
        "card_name": f"Card {drop['position']}",
        "drop_key": drop["drop_key"],
        "drop_name": drop["drop_name"],
        "quantity": 1,
        "reviewed_at": reviewed,
        "submitted_at": reviewed,
    }


@pytest.fixture
def team_home(deps: dict[str, Any]) -> dict[str, Any]:
    sam = ObjectId()
    deps["players"].page.return_value = (
        [roster_row(HAL, "Holy Hal", "captain"), roster_row(sam, "Sam"), roster_row(PETE, "Pete")],
        3,
    )
    submissions = deps["service"]._submissions
    # Hal: 3 rare drops on tiles 1-3 (10 points each). Pete moved to Saradomin later: his
    # two Zamorak drops don't count here. Sam: nothing.
    accepted_drops = submissions.accepted_drops.return_value
    hal_tile_3 = next(d for d in accepted_drops if d["player_id"] == HAL and d["position"] == 3)
    gone_tile_5 = next(d for d in accepted_drops if d["player_id"] == GONE)
    submissions.recent_accepted_drops.return_value = [
        recent(hal_tile_3, ACCEPTED_AT),
        recent(gone_tile_5, ACCEPTED_AT),
    ]
    return {**deps, "sam": sam}


async def test_team_home_ranks_only_own_team_members_by_points(team_home: dict[str, Any]) -> None:
    result = await team_home["service"].own_team_home(str(EVENT_ID), USER)

    assert (result.team_name, result.team_color) == ("Saradomin", "#2F5592")
    rows = [(m.display_name, m.position, m.tied, m.points, m.drop_count) for m in result.members]
    # Hal 30 points; Pete's Zamorak drops stay with Zamorak, so he ties with Sam on 0.
    assert rows == [("Holy Hal", 1, False, 30, 3), ("Pete", 2, True, 0, 0), ("Sam", 2, True, 0, 0)]
    assert result.members[0].role == "captain"
    assert result.members[0].timezone == "Europe/London"
    page = team_home["players"].page.await_args
    assert page.kwargs["team_id"] == str(SA)
    assert page.kwargs["status"] == "approved"


async def test_team_home_recent_drops_show_player_and_points(team_home: dict[str, Any]) -> None:
    result = await team_home["service"].own_team_home(str(EVENT_ID), USER)

    first, second = result.recent_drops
    assert (first.player_name, first.card_name, first.drop_name, first.points) == (
        "Holy Hal",
        "Card 3",
        "Rare",
        10,
    )
    assert first.accepted_at == ACCEPTED_AT
    # A player no longer on the team is still named.
    assert (second.player_name, second.points) == ("Gone Gary", 5)
    call = team_home["service"]._submissions.recent_accepted_drops.await_args
    assert call.args[1] == SA and call.args[2] == 10


async def test_team_home_shows_the_team_while_the_event_is_a_draft(
    team_home: dict[str, Any],
) -> None:
    """091: a member placed during preparation sees the team before the event starts."""
    team_home["events"].get.return_value = {
        **team_home["events"].get.return_value,
        "status": "draft",
    }
    team_home["service"]._submissions.accepted_drops.return_value = []
    team_home["service"]._submissions.recent_accepted_drops.return_value = []

    result = await team_home["service"].own_team_home(str(EVENT_ID), USER)

    assert result.team_name == "Saradomin"
    assert [(m.display_name, m.points) for m in result.members] == [
        ("Holy Hal", 0),
        ("Pete", 0),
        ("Sam", 0),
    ]
    assert result.recent_drops == []


async def test_team_home_needs_a_team(team_home: dict[str, Any]) -> None:
    team_home["players"].get_for_user.return_value = player(HAL, None, "Holy Hal")
    with pytest.raises(AppException) as error:
        await team_home["service"].own_team_home(str(EVENT_ID), USER)
    assert error.value.status_code == 403


async def test_admin_sees_any_team_board_matching_the_ranking(deps: dict[str, Any]) -> None:
    """058: the team board in the ranking shows the same numbers as its ranking row."""
    zamorak = {"_id": ZA, "name": "Zamorak", "color": None}
    deps["service"]._teams.get.return_value = zamorak

    score = await deps["service"].team_score(str(EVENT_ID), str(ZA))
    ranking = await deps["service"].ranking(str(EVENT_ID))

    row = next(team for team in ranking.teams if team.team_name == "Zamorak")
    assert score.team_name == "Zamorak"
    assert (score.completed_tiles, score.total) == (row.completed_tiles, row.total) == (1, 10)
    assert [tile.complete for tile in score.tiles][:2] == [True, False]


async def test_team_board_of_another_event_is_not_found(deps: dict[str, Any]) -> None:
    deps["service"]._teams.get.return_value = None
    with pytest.raises(NotFoundError):
        await deps["service"].team_score(str(EVENT_ID), str(ObjectId()))


def finished(deps: dict[str, Any], days_ago: float, **extra: Any) -> None:
    ended = datetime.now(UTC) - timedelta(days=days_ago)
    deps["events"].get.return_value = {
        **deps["events"].get.return_value,
        "status": "finished",
        "finished_at": ended,
        "updated_at": ended,
        **extra,
    }


async def test_podium_shows_the_top_three_for_a_week_after_finishing(deps: dict[str, Any]) -> None:
    finished(deps, 2)
    deps["service"]._submissions.pending_counts.return_value = {}

    podium = await deps["service"].podium(str(EVENT_ID))

    rows = [(team.team_name, team.position, team.total) for team in podium.teams]
    assert rows == [("Saradomin", 1, 55), ("Zamorak", 2, 10), ("Guthix", 3, 0)]
    assert podium.teams[0].members == ["Holy Hal"] and podium.final


async def test_podium_is_provisional_while_submissions_wait(deps: dict[str, Any]) -> None:
    finished(deps, 1)
    deps["service"]._submissions.pending_counts.return_value = {"drop": 2}
    assert not (await deps["service"].podium(str(EVENT_ID))).final


@pytest.mark.parametrize("days_ago", [8, None])
async def test_podium_is_hidden_after_a_week_and_before_finishing(
    deps: dict[str, Any], days_ago: float | None
) -> None:
    if days_ago is not None:
        finished(deps, days_ago)
    with pytest.raises(AppException) as error:
        await deps["service"].podium(str(EVENT_ID))
    assert error.value.status_code == 404


async def test_podium_of_events_finished_before_071_uses_updated_at(deps: dict[str, Any]) -> None:
    finished(deps, 3)
    deps["events"].get.return_value.pop("finished_at")
    deps["service"]._submissions.pending_counts.return_value = {}
    assert len((await deps["service"].podium(str(EVENT_ID))).teams) == 3


def captain(key: ObjectId, team: ObjectId, name: str, user_id: ObjectId) -> Any:
    return {**player(key, team, name), "role": "captain", "user_id": user_id}


async def test_podium_teams_show_their_captains_character_and_bingos(
    deps: dict[str, Any],
) -> None:
    finished(deps, 2)
    hal_user, pete_user = ObjectId(), ObjectId()
    deps["players"].list_assigned.return_value = [
        captain(HAL, SA, "Holy Hal", hal_user),
        captain(PETE, ZA, "Prayer Pete", pete_user),
    ]
    deps["profiles"].showcase.return_value = {
        hal_user: {"_id": hal_user, "accounts": [], "character": {"version": "v1"}}
    }
    deps["service"]._submissions.pending_counts.return_value = {}

    podium = await deps["service"].podium(str(EVENT_ID))

    rows = [(team.captain, team.character_version, team.completed_lines) for team in podium.teams]
    assert rows == [("Holy Hal", "v1", 1), ("Prayer Pete", None, 0), (None, None, 0)]


async def test_podium_tiles_show_only_the_drops_that_counted(deps: dict[str, Any]) -> None:
    finished(deps, 2)
    submissions = deps["service"]._submissions
    submissions.pending_counts.return_value = {}
    submissions.accepted_drops.return_value = [
        accepted(SA, HAL, 1, 1),
        accepted(SA, GONE, 1, 2),
        accepted(SA, HAL, 1, 2),  # the tile was already complete
        accepted(ZA, PETE, 1, 1),
    ]
    deps["adjustments"].active.return_value = [
        {
            "_id": ObjectId(),
            "team_id": SA,
            "position": 2,
            "progress": 0.5,
            "player_id": None,
            "reason": "private note",
        }
    ]

    podium = await deps["service"].podium(str(EVENT_ID))

    first, second = podium.teams[0].tiles[:2]
    assert (first.complete, first.progress, first.requirement) == (True, 5, 2)
    assert [(row.name, row.player, row.quantity, row.progress) for row in first.drops] == [
        ("Unique", "Holy Hal", 1, 1),
        ("Rare", "Gone Gary", 1, 1),
    ]
    manual = second.drops[0]
    assert (manual.name, manual.player, manual.progress, manual.manual) == (None, None, 0.5, True)
    assert "private note" not in podium.model_dump_json()
    zamorak = next(team for team in podium.teams if team.team_name == "Zamorak")
    assert (zamorak.tiles[0].complete, zamorak.tiles[0].progress) == (False, 1)


async def test_podium_leaves_out_the_fourth_place(deps: dict[str, Any]) -> None:
    finished(deps, 2)
    deps["service"]._submissions.pending_counts.return_value = {}
    armadyl = {"_id": ObjectId(), "name": "Armadyl", "color": None}
    teams = deps["service"]._teams
    teams.list.return_value = [*teams.list.return_value, armadyl]
    # Third place gets a complete tile, so Armadyl's 0 points are 4th.
    deps["service"]._submissions.accepted_drops.return_value = [
        *(accepted(SA, HAL, position, 2) for position in (1, 2, 3)),
        *(accepted(ZA, PETE, position, 2) for position in (1, 2)),
        accepted(GU, GONE, 5, 2),
        accepted(armadyl["_id"], PETE, 6, 1),
    ]

    podium = await deps["service"].podium(str(EVENT_ID))

    assert len(podium.teams) == 3 and "Armadyl" not in podium.model_dump_json()


async def test_a_podium_player_is_found_only_while_the_podium_shows(deps: dict[str, Any]) -> None:
    user_id = ObjectId()
    deps["players"].list_assigned.return_value = [captain(HAL, SA, "Holy Hal", user_id)]
    service = deps["service"]
    with pytest.raises(AppException) as active:
        await service.podium_player(str(EVENT_ID), str(HAL))
    assert active.value.status_code == 404
    assert await service.podium_player(str(EVENT_ID), str(HAL), preview=True) == str(user_id)

    finished(deps, 2)
    assert await service.podium_player(str(EVENT_ID), str(HAL)) == str(user_id)
    with pytest.raises(NotFoundError):
        await service.podium_player(str(EVENT_ID), str(PETE))

    finished(deps, 8)
    with pytest.raises(AppException):
        await service.podium_player(str(EVENT_ID), str(HAL))


async def test_contributors_match_the_ranking_and_leave_out_other_teams(
    deps: dict[str, Any],
) -> None:
    finished(deps, 2)
    service = deps["service"]
    service._submissions.pending_counts.return_value = {}
    armadyl, zero = ObjectId(), ObjectId()
    user = ObjectId()
    service._teams.list.return_value = [
        *service._teams.list.return_value,
        {"_id": armadyl, "name": "Armadyl", "color": None},
    ]
    service._submissions.accepted_drops.return_value = [
        *(accepted(SA, HAL, position, 2) for position in (1, 2, 3)),
        accepted(SA, zero, 4, 2),
        *(accepted(ZA, PETE, position, 2) for position in (1, 2)),
        accepted(GU, GONE, 5, 2),
    ]
    fourth = player(ObjectId(), armadyl, "Fourth Fay")
    deps["players"].list_assigned.return_value = [
        {**player(HAL, SA, "Holy Hal"), "user_id": user},
        player(zero, SA, "Second Sue"),
        player(ObjectId(), SA, "Zero Zed"),
        player(PETE, ZA, "Prayer Pete"),
        fourth,
    ]
    deps["profiles"].showcase.return_value = {
        user: {
            "_id": user,
            "accounts": [{"is_main": True, "wom_status": "tracked", "total_level": 2250}],
            "character": {"version": "v7"},
        }
    }

    podium = await service.podium(str(EVENT_ID))
    ranking = await service.ranking(str(EVENT_ID))

    shown = {row.player_id: row for row in podium.contributors}
    assert str(fourth["_id"]) not in shown and str(GONE) not in shown
    in_ranking = [(row.player_id, row.contribution) for row in ranking.players]
    assert [(row.player_id, row.contribution) for row in podium.contributors] == [
        row for row in in_ranking if row[0] in shown
    ]
    hal = shown[str(HAL)]
    assert (hal.tier, hal.character_version, hal.team_share) == ("end", "v7", 0.75)
    names = {row.display_name: row for row in podium.contributors}
    assert names["Zero Zed"].contribution == 0 and names["Zero Zed"].tier is None
    assert str(user) not in podium.model_dump_json()


async def test_the_preview_works_before_and_after_the_public_window(deps: dict[str, Any]) -> None:
    service = deps["service"]
    service._submissions.pending_counts.return_value = {}
    running = await service.podium(str(EVENT_ID), preview=True)
    assert running.finished_at is None and len(running.teams) == 3

    finished(deps, 30)
    assert (await service.podium(str(EVENT_ID), preview=True)).finished_at is not None

    deps["events"].get.return_value = {**deps["events"].get.return_value, "status": "draft"}
    with pytest.raises(AppException) as draft:
        await service.podium(str(EVENT_ID), preview=True)
    assert draft.value.status_code == 409


def with_per_drop_bonus_card(document: dict[str, Any], cap: int) -> dict[str, Any]:
    bonus_card = {**document["positions"][0], "position": 10, "row": 4, "column": 1}
    return {
        **document,
        "bonus_slots": 1,
        "bonus_scoring": "per_drop",
        "bonus_cap": cap,
        "positions": [*document["positions"], {**bonus_card, "bonus": True}],
    }


async def test_per_drop_bonus_card_scores_drops_up_to_the_board_cap(
    deps: dict[str, Any],
) -> None:
    deps["boards"].get_by_event.return_value = with_per_drop_bonus_card(board(), cap=3)
    submissions = deps["service"]._submissions
    submissions.accepted_drops.return_value = [
        accepted(SA, HAL, 10, 2),
        accepted(SA, PETE, 10, 2),
        accepted(SA, HAL, 10, 1),
    ]

    score = await deps["service"].own_team(str(EVENT_ID), USER)
    ranking = await deps["service"].ranking(str(EVENT_ID))

    bonus = score.tiles[-1]
    assert (bonus.progress, bonus.requirement, bonus.points, bonus.complete) == (5, 3, 3, True)
    assert (score.bonus_points, score.total, score.bonus_scoring) == (3, 3, "per_drop")
    points = {player.display_name: player.contribution for player in ranking.players}
    assert points == {"Holy Hal": 2, "Prayer Pete": 1}


def with_pets_bonus_card(document: dict[str, Any], collects: bool) -> dict[str, Any]:
    """A per-drop "Pets" bonus card (cap 20) listing the grid's "Rare" item, worth 3 there."""
    pets = {
        "position": 10,
        "row": 4,
        "column": 1,
        "bonus": True,
        "card": {
            "tile_score": 0,
            "completion_requirement": 1,
            "collects_board_drops": collects,
            "drops": [{"key": "pet-rare", "name": "rare", "progress_weight": 3}],
        },
    }
    return {
        **document,
        "bonus_slots": 1,
        "bonus_scoring": "per_drop",
        "bonus_cap": 20,
        "positions": [*document["positions"], pets],
    }


@pytest.mark.parametrize(("collects", "bonus_points"), [(True, 3), (False, 0)])
async def test_a_drop_on_a_grid_tile_also_counts_on_a_collecting_bonus_card(
    deps: dict[str, Any], collects: bool, bonus_points: int
) -> None:
    deps["boards"].get_by_event.return_value = with_pets_bonus_card(board(), collects)
    pet = accepted(SA, HAL, 1, 2)
    deps["service"]._submissions.accepted_drops.return_value = [pet]
    deps["service"]._submissions.recent_accepted_drops.return_value = [recent(pet, ACCEPTED_AT)]
    deps["players"].page.return_value = ([roster_row(HAL, "Holy Hal", "captain")], 1)

    score = await deps["service"].own_team(str(EVENT_ID), USER)
    home = await deps["service"].own_team_home(str(EVENT_ID), USER)

    assert (score.tiles[0].complete, score.tile_points) == (True, 10)
    assert score.bonus_points == bonus_points
    assert home.members[0].drop_count == 1
    assert home.members[0].points == 10 + bonus_points
    assert home.recent_drops[0].points == 10 + bonus_points


async def test_a_drop_on_the_collecting_card_itself_counts_once(deps: dict[str, Any]) -> None:
    deps["boards"].get_by_event.return_value = with_pets_bonus_card(board(), collects=True)
    direct = {**accepted(SA, HAL, 10), "drop_key": "pet-rare", "drop_name": "rare"}
    deps["service"]._submissions.accepted_drops.return_value = [direct]

    score = await deps["service"].own_team(str(EVENT_ID), USER)

    assert (score.bonus_points, score.tile_points) == (3, 0)


ADMIN = CurrentUser(id=str(ObjectId()), discord_id="9", username="felps_", is_admin=True)


def adjustment(team: ObjectId, position: int, progress: float, credited: ObjectId | None) -> Any:
    return {
        "_id": ObjectId(),
        "event_id": EVENT_ID,
        "team_id": team,
        "position": position,
        "progress": progress,
        "player_id": credited,
        "reason": "Raid completions checked on DropTracker",
        "created_by": ADMIN.id,
        "created_by_name": "felps_",
        "created_at": datetime.now(UTC),
    }


async def test_manual_progress_counts_for_the_team_and_the_credited_player(
    deps: dict[str, Any],
) -> None:
    """114: like an accepted drop; credited to nobody it adds to the team only."""
    deps["adjustments"].active.return_value = [
        adjustment(SA, 4, 2, HAL),
        adjustment(SA, 5, 2, None),
    ]

    score = await deps["service"].own_team(str(EVENT_ID), USER)
    ranking = await deps["service"].ranking(str(EVENT_ID))

    assert score.completed_tiles == 5
    fourth = next(tile for tile in score.tiles if tile.position == 4)
    assert fourth.drops[0].drop_name == "Manual progress" and fourth.drops[0].progress == 2
    points = {row.display_name: row.contribution for row in ranking.players}
    assert points["Holy Hal"] == 40.0


async def test_admins_add_manual_progress_with_a_reason(deps: dict[str, Any]) -> None:
    deps["players"].get_many.return_value = {HAL: player(HAL, SA, "Holy Hal")}
    payload = ProgressAdjustmentCreate(
        position=4, progress=0.3, player_id=str(HAL), reason="  ToB completion  "
    )

    added = await deps["service"].add_adjustment(str(EVENT_ID), str(SA), payload, ADMIN)

    stored = deps["adjustments"].insert.await_args.args[0]
    assert (stored["position"], stored["progress"], stored["player_id"]) == (4, 0.3, HAL)
    assert stored["reason"] == "ToB completion" and stored["created_by_name"] == "felps_"
    assert (added.card_name, added.player_name) == ("Tile 4", "Holy Hal")


async def test_manual_progress_refuses_completed_tiles_other_teams_and_closed_events(
    deps: dict[str, Any],
) -> None:
    complete = ProgressAdjustmentCreate(position=1, progress=1, reason="x")
    with pytest.raises(AppException, match="already completed"):
        await deps["service"].add_adjustment(str(EVENT_ID), str(SA), complete, ADMIN)

    deps["players"].get_many.return_value = {PETE: player(PETE, ZA, "Prayer Pete")}
    other_team = ProgressAdjustmentCreate(position=4, progress=1, player_id=str(PETE), reason="x")
    with pytest.raises(AppException, match="isn't on this team"):
        await deps["service"].add_adjustment(str(EVENT_ID), str(SA), other_team, ADMIN)

    deps["events"].get.return_value = {**deps["events"].get.return_value, "status": "finished"}
    with pytest.raises(AppException, match="while the event is active"):
        await deps["service"].add_adjustment(
            str(EVENT_ID),
            str(SA),
            ProgressAdjustmentCreate(position=4, progress=1, reason="x"),
            ADMIN,
        )
    deps["adjustments"].insert.assert_not_awaited()


async def test_removing_manual_progress_stops_it_counting(deps: dict[str, Any]) -> None:
    added = adjustment(SA, 4, 2, None)
    deps["adjustments"].get.return_value = added
    deps["adjustments"].remove.return_value = {**added, "removed_at": datetime.now(UTC)}

    removed = await deps["service"].remove_adjustment(str(added["_id"]), ADMIN)

    deps["adjustments"].remove.assert_awaited_once_with(added["_id"], ADMIN.id)
    assert removed.id == str(added["_id"])
    deps["adjustments"].get.return_value = {**added, "removed_at": datetime.now(UTC)}
    with pytest.raises(NotFoundError):
        await deps["service"].remove_adjustment(str(added["_id"]), ADMIN)


async def test_infographics_are_public_only_for_podium_teams_in_the_window(
    deps: dict[str, Any],
) -> None:
    service = deps["service"]
    for days in (None, 8):  # still active, then finished too long ago
        if days:
            finished(deps, days)
        for team_id in (None, str(SA)):
            with pytest.raises(AppException) as hidden:
                await service.require_podium_team(str(EVENT_ID), team_id)
            assert hidden.value.status_code == 404

    finished(deps, 2)
    await service.require_podium_team(str(EVENT_ID), None)
    await service.require_podium_team(str(EVENT_ID), str(SA))
    with pytest.raises(NotFoundError):
        await service.require_podium_team(str(EVENT_ID), str(ObjectId()))
