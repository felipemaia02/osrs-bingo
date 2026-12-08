from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock, MagicMock

import pytest
from bson import ObjectId

from app.modules.droptracker.bingo import DropTrackerBingo, Outcome
from app.modules.droptracker.repository import (
    DROPS_COLLECTION,
    STATE_COLLECTION,
    DropRepository,
)

START = datetime(2026, 10, 20, tzinfo=UTC)
EVENT = {
    "_id": ObjectId(),
    "status": "active",
    "start_at": START,
    "end_at": START + timedelta(days=14),
}
PLAYER = {
    "_id": ObjectId(),
    "user_id": ObjectId(),
    "team_id": ObjectId(),
    "display_name": "Hepo Lainen",
    "status": "approved",
}


def card(name: str, *drops: tuple[str, float, list[str]], position: int) -> dict[str, Any]:
    return {
        "position": position,
        "row": 1,
        "column": position,
        "card": {
            "card_id": f"card-{position}",
            "card_revision": 1,
            "name": name,
            "requires_preverification": False,
            "drops": [
                {
                    "key": item.lower().replace(" ", "-"),
                    "name": item,
                    "progress_weight": weight,
                    "aliases": aliases,
                }
                for item, weight, aliases in drops
            ],
        },
    }


BOARD = {
    "status": "published",
    "positions": [
        card(
            "Alchemical Hydra",
            ("Hydra's claw", 3, ["Hydras claw"]),
            ("Hydra leather", 1, []),
            position=1,
        ),
        card("Slayer Bosses", ("Hydra leather", 1, []), position=2),
        card("Barrows", ("Dharok's helm", 1, []), position=3),
        card("Skilling Tools", ("Dragon pickaxe", 2, []), position=4),
        card("Wilderness Trio", ("Dragon pickaxe", 2, []), position=5),
    ],
}


def drop(drop_id: int, item: str, npc: str = "Alchemical Hydra", **extra: Any) -> dict[str, Any]:
    return {
        "drop_id": drop_id,
        "player_name": "hepo_lainen",
        "npc_name": npc,
        "item_name": item,
        "quantity": 1,
        "received_at": START + timedelta(days=1),
        "image_url": "https://video.droptracker.io/claw.png",
        **extra,
    }


@pytest.fixture
def deps() -> dict[str, AsyncMock]:
    drops, events, players, boards, submissions = (AsyncMock() for _ in range(5))
    events.list.return_value = [EVENT]
    boards.get_by_event.return_value = BOARD
    players.approved_with_team.return_value = [PLAYER]
    submissions.insert.return_value = True
    submissions.unconfirmed_manual_drops.return_value = []
    submissions.preverifications_sent.return_value = {}
    drops.mark_outside_window.return_value = 0
    return {
        "drops": drops,
        "events": events,
        "players": players,
        "boards": boards,
        "submissions": submissions,
    }


async def run(deps: dict[str, AsyncMock], *drops_: dict[str, Any]) -> dict[str, int]:
    deps["drops"].unprocessed.return_value = list(drops_)
    bingo = DropTrackerBingo(
        deps["drops"], deps["events"], deps["players"], deps["boards"], deps["submissions"]
    )
    return await bingo.process()


def inserted(deps: dict[str, AsyncMock]) -> list[dict[str, Any]]:
    return [call.args[0] for call in deps["submissions"].insert.await_args_list]


async def test_a_card_drop_from_an_event_player_becomes_a_pending_submission(deps) -> None:  # type: ignore[no-untyped-def]
    counts = await run(deps, drop(1, "Hydra's claw"))

    assert counts == {Outcome.CREATED: 1}
    [document] = inserted(deps)
    assert document["status"] == "pending" and document["source"] == "droptracker"
    assert document["position"] == 1 and document["drop_key"] == "hydra's-claw"
    assert document["progress_weight"] == 3 and document["droptracker_drop_id"] == 1
    assert document["screenshot_url"].endswith("claw.png")
    assert document["note"].startswith("Automatic · Alchemical Hydra · x1")
    deps["drops"].mark.assert_awaited_with(1, Outcome.CREATED, EVENT["_id"])


async def test_aliases_and_case_match_items(deps) -> None:  # type: ignore[no-untyped-def]
    assert await run(deps, drop(1, "HYDRAS CLAW")) == {Outcome.CREATED: 1}


async def test_alts_items_off_the_board_and_late_drops_create_nothing(deps) -> None:  # type: ignore[no-untyped-def]
    counts = await run(
        deps,
        drop(1, "Hydra's claw", player_name="Hepo Iron"),
        drop(2, "Bones"),
        drop(3, "Hydra's claw", received_at=START + timedelta(days=20)),
    )

    assert counts == {Outcome.NOT_IN_EVENT: 1, Outcome.NO_CARD: 1, Outcome.OUTSIDE_WINDOW: 1}
    deps["submissions"].insert.assert_not_awaited()


async def test_the_card_named_like_the_npc_wins_otherwise_the_reviewer_picks_the_tile(deps) -> None:  # type: ignore[no-untyped-def]
    await run(deps, drop(1, "Hydra leather", npc="Alchemical Hydra"))
    [document] = inserted(deps)
    assert document["position"] == 1 and "tile_options" not in document

    deps["submissions"].insert.reset_mock()
    await run(deps, drop(2, "Dragon pickaxe", npc="Artio"))
    [document] = inserted(deps)
    assert document["position"] == 4
    assert document["tile_options"] == [
        {"position": 4, "drop_key": "dragon-pickaxe"},
        {"position": 5, "drop_key": "dragon-pickaxe"},
    ]


async def test_a_bonus_row_tile_counts_the_drop_on_its_own(deps) -> None:  # type: ignore[no-untyped-def]
    """110: a drop counts on one main-board tile only; a bonus tile (the pet card) also counts."""
    pet = card("Pet", ("Dragon pickaxe", 1, []), position=6) | {"bonus": True}
    deps["boards"].get_by_event.return_value = {**BOARD, "positions": [*BOARD["positions"], pet]}

    assert await run(deps, drop(1, "Dragon pickaxe", npc="Artio")) == {Outcome.CREATED: 1}
    main, bonus = inserted(deps)
    assert [option["position"] for option in main["tile_options"]] == [4, 5]
    assert bonus["position"] == 6 and "tile_options" not in bonus
    assert "Also matches: Pet" in main["note"]


async def test_a_manual_submission_on_any_of_the_tiles_is_confirmed(deps) -> None:  # type: ignore[no-untyped-def]
    """110: the player already picked the tile by sending it there by hand."""
    deps["submissions"].unconfirmed_manual_drops.side_effect = [[], manuals(2)]
    deps["submissions"].confirm_with_droptracker.return_value = True

    assert await run(deps, drop(1, "Dragon pickaxe", npc="Artio")) == {Outcome.CONFIRMED_MANUAL: 1}
    assert deps["submissions"].unconfirmed_manual_drops.await_args.args[1] == 5
    deps["submissions"].insert.assert_not_awaited()


async def test_manual_submissions_never_cancel_automatic_drops(deps) -> None:  # type: ignore[no-untyped-def]
    """035: every automatic drop reaches review; likely duplicates are flagged there."""
    counts = await run(deps, drop(1, "Hydra's claw"), drop(2, "Hydra's claw"))

    assert counts == {Outcome.CREATED: 2}
    assert len(inserted(deps)) == 2


async def test_a_drop_the_player_already_sent_by_hand_confirms_it_instead_of_queuing(deps) -> None:  # type: ignore[no-untyped-def]
    """102: DropTracker publishes ~1 h late, so players often send first."""
    received = START + timedelta(days=1)
    manual = {"_id": ObjectId(), "submitted_at": received + timedelta(minutes=4)}
    deps["submissions"].unconfirmed_manual_drops.return_value = [manual]
    deps["submissions"].confirm_with_droptracker.return_value = True

    counts = await run(deps, drop(1, "Hydra's claw"))

    assert counts == {Outcome.CONFIRMED_MANUAL: 1}
    deps["submissions"].insert.assert_not_awaited()
    deps["submissions"].unconfirmed_manual_drops.assert_awaited_once_with(
        PLAYER["_id"],
        1,
        "hydra's-claw",
        received - timedelta(minutes=5),
        received + timedelta(hours=3),
    )
    deps["submissions"].confirm_with_droptracker.assert_awaited_once_with(
        manual["_id"], 1, received, "https://video.droptracker.io/claw.png"
    )


def manuals(*minutes_after: int) -> list[dict[str, Any]]:
    received = START + timedelta(days=1)
    return [
        {"_id": ObjectId(), "submitted_at": received + timedelta(minutes=minutes)}
        for minutes in minutes_after
    ]


async def test_without_a_manual_one_the_drop_is_queued(deps) -> None:  # type: ignore[no-untyped-def]
    assert await run(deps, drop(1, "Hydra's claw")) == {Outcome.CREATED: 1}
    deps["submissions"].confirm_with_droptracker.assert_not_awaited()


async def test_with_several_manual_ones_the_closest_to_the_drop_is_confirmed(deps) -> None:  # type: ignore[no-untyped-def]
    """105: no longer gives up when several fit; the others stay as they are."""
    far, close = manuals(90, 3)
    deps["submissions"].unconfirmed_manual_drops.return_value = [far, close]
    deps["submissions"].confirm_with_droptracker.return_value = True

    assert await run(deps, drop(1, "Hydra's claw")) == {Outcome.CONFIRMED_MANUAL: 1}
    assert deps["submissions"].confirm_with_droptracker.await_args.args[0] == close["_id"]


async def test_a_drop_of_several_items_counts_once(deps) -> None:  # type: ignore[no-untyped-def]
    """108: a set of 2 metal sheets is one drop: it confirms one manual submission, or is
    queued as one."""
    first, second = manuals(1, 2)
    deps["submissions"].unconfirmed_manual_drops.return_value = [second, first]
    deps["submissions"].confirm_with_droptracker.return_value = True

    assert await run(deps, drop(1, "Hydra's claw", quantity=2)) == {Outcome.CONFIRMED_MANUAL: 1}
    deps["submissions"].confirm_with_droptracker.assert_awaited_once()
    assert deps["submissions"].confirm_with_droptracker.await_args.args[0] == first["_id"]

    deps["submissions"].unconfirmed_manual_drops.return_value = []
    assert await run(deps, drop(2, "Hydra's claw", quantity=3)) == {Outcome.CREATED: 1}
    assert inserted(deps)[0]["quantity"] == 1


async def test_a_bundle_with_an_exact_amount_counts_once(deps) -> None:  # type: ignore[no-untyped-def]
    board = restricted()
    board["positions"][0]["card"]["drops"][0]["exact_quantity"] = 25
    deps["boards"].get_by_event.return_value = board

    assert await run(deps, drop(1, "Hydra's claw", quantity=25)) == {Outcome.CREATED: 1}
    assert inserted(deps)[0]["quantity"] == 1


async def test_a_manual_already_confirmed_meanwhile_lets_the_drop_be_queued(deps) -> None:  # type: ignore[no-untyped-def]
    deps["submissions"].unconfirmed_manual_drops.return_value = manuals(2)
    deps["submissions"].confirm_with_droptracker.return_value = False

    assert await run(deps, drop(1, "Hydra's claw")) == {Outcome.CREATED: 1}


async def test_the_repository_looks_for_unconfirmed_manual_drops_in_the_window() -> None:
    from app.modules.submissions.repository import SubmissionRepository

    collection = MagicMock()
    collection.find.return_value.__aiter__.return_value = []
    collection.update_one = AsyncMock(return_value=MagicMock(modified_count=1))
    repository = SubmissionRepository({"submissions": collection})
    player, earliest, latest = ObjectId(), START, START + timedelta(hours=3)

    await repository.unconfirmed_manual_drops(player, 1, "claw", earliest, latest)
    query = collection.find.call_args.args[0]
    assert query["source"] == {"$ne": "droptracker"}
    assert query["droptracker_drop_id"] == {"$exists": False}
    assert query["droptracker_confirms"] == {"$exists": False}
    assert query["status"] == {"$in": ["pending", "accepted"]}
    assert query["submitted_at"] == {"$gte": earliest, "$lte": latest}

    submission = ObjectId()
    assert await repository.confirm_with_droptracker(submission, 7, START, None)
    target, change = collection.update_one.await_args.args
    assert target == {
        "_id": submission,
        "droptracker_drop_id": {"$exists": False},
        "droptracker_confirms": {"$exists": False},
    }
    assert change["$set"]["droptracker_confirms"] == 7


async def test_a_drop_already_imported_is_reported_as_such(deps) -> None:  # type: ignore[no-untyped-def]
    deps["submissions"].insert.return_value = False

    assert await run(deps, drop(1, "Hydra's claw")) == {Outcome.ALREADY_IMPORTED: 1}


async def test_nothing_happens_without_an_active_event_or_published_board(deps) -> None:  # type: ignore[no-untyped-def]
    deps["events"].list.return_value = []
    assert await run(deps, drop(1, "Hydra's claw")) == {}
    deps["events"].list.return_value = [EVENT]
    deps["boards"].get_by_event.return_value = {**BOARD, "status": "draft"}
    assert await run(deps, drop(1, "Hydra's claw")) == {}
    deps["drops"].mark.assert_not_awaited()


def linked_board() -> dict[str, Any]:
    """Feature 033: drops linked to OSRS item IDs."""
    nests = card("Bird nests", ("Bird nest (seeds)", 1, []), position=1)
    nests["card"]["drops"][0].update(item_ids=[22798], match_by_name=False)
    logs = card("Woodcutting", ("Oak logs", 1, []), position=2)
    logs["card"]["drops"][0].update(item_ids=[1521], match_by_name=True)
    claw = card("Alchemical Hydra", ("Hydras Claw (typo)", 3, []), position=3)
    claw["card"]["drops"][0].update(item_ids=[22966], match_by_name=True)
    return {"status": "published", "positions": [nests, logs, claw]}


async def test_linked_drops_match_by_item_id_even_when_the_name_differs(deps) -> None:  # type: ignore[no-untyped-def]
    deps["boards"].get_by_event.return_value = linked_board()

    counts = await run(deps, drop(1, "Hydra's claw", item_id=22966))

    assert counts == {Outcome.CREATED: 1}
    assert inserted(deps)[0]["position"] == 3


async def test_any_version_drops_also_match_by_name_for_noted_items(deps) -> None:  # type: ignore[no-untyped-def]
    deps["boards"].get_by_event.return_value = linked_board()

    counts = await run(deps, drop(1, "Oak logs", npc="Tree", item_id=1522))

    assert counts == {Outcome.CREATED: 1}
    assert inserted(deps)[0]["position"] == 2


async def test_a_specific_version_ignores_other_items_with_the_same_name(deps) -> None:  # type: ignore[no-untyped-def]
    deps["boards"].get_by_event.return_value = linked_board()

    counts = await run(
        deps,
        drop(1, "Bird nest", npc="Tree", item_id=5074),
        drop(2, "Bird nest (seeds)", npc="Tree", item_id=5075),
        drop(3, "Bird nest", npc="Tree", item_id=22798),
    )

    assert counts == {Outcome.NO_CARD: 2, Outcome.CREATED: 1}
    [document] = inserted(deps)
    assert document["droptracker_drop_id"] == 3


async def test_late_joiners_only_get_drops_from_after_they_joined_a_team(deps) -> None:  # type: ignore[no-untyped-def]
    """037: drops received before the player was placed in a team don't count."""
    late = {**PLAYER, "team_assigned_at": START + timedelta(days=1, hours=1)}
    deps["players"].approved_with_team.return_value = [late]

    counts = await run(
        deps,
        drop(1, "Hydra's claw"),  # START + 1 day: before joining the team
        drop(2, "Hydra's claw", received_at=START + timedelta(days=2)),
    )

    assert counts == {Outcome.BEFORE_TEAM: 1, Outcome.CREATED: 1}
    assert [doc["droptracker_drop_id"] for doc in inserted(deps)] == [2]


def tempoross_board(exact_quantity: int | None) -> dict[str, Any]:
    """Feature 090: only Tempoross's fixed 25-page drop counts, not the random amounts."""
    pages = card("Tempoross", ("Soaked page", 1, []), position=1)
    pages["card"]["drops"][0].update(item_ids=[25578], exact_quantity=exact_quantity)
    return {"status": "published", "positions": [pages]}


async def test_a_drop_with_an_exact_quantity_only_matches_that_amount(deps) -> None:  # type: ignore[no-untyped-def]
    deps["boards"].get_by_event.return_value = tempoross_board(25)

    counts = await run(
        deps,
        drop(1, "Soaked page", npc="Reward pool", item_id=25578, quantity=7),
        drop(2, "Soaked page", npc="Reward pool", item_id=25578, quantity=25),
        drop(3, "Soaked page", npc="Reward pool", item_id=25578, quantity=26),
    )

    assert counts == {Outcome.NO_CARD: 2, Outcome.CREATED: 1}
    [document] = inserted(deps)
    assert document["droptracker_drop_id"] == 2
    # BR-001: the stack counts once, like any drop.
    assert document["quantity"] == 1


async def test_without_an_exact_quantity_any_amount_matches(deps) -> None:  # type: ignore[no-untyped-def]
    deps["boards"].get_by_event.return_value = tempoross_board(None)

    counts = await run(deps, drop(1, "Soaked page", npc="Reward pool", item_id=25578, quantity=7))

    assert counts == {Outcome.CREATED: 1}


async def test_drops_from_outside_the_event_are_cleared_in_one_write_first(deps) -> None:  # type: ignore[no-untyped-def]
    """Drops stored between events are marked at once, so they never hold up the event's own
    drops (the queue used to read them 1000 at a time, oldest first)."""
    deps["drops"].mark_outside_window.return_value = 316_193

    counts = await run(deps, drop(1, "Hydra's claw"))

    assert counts == {Outcome.OUTSIDE_WINDOW: 316_193, Outcome.CREATED: 1}
    deps["drops"].mark_outside_window.assert_awaited_once_with(
        EVENT["start_at"], EVENT["end_at"], Outcome.OUTSIDE_WINDOW, EVENT["_id"]
    )
    assert deps["drops"].unprocessed.await_args.args[1:] == (EVENT["start_at"], EVENT["end_at"])


async def test_the_repository_only_queues_drops_from_the_event_window() -> None:
    collection = MagicMock()
    collection.update_many = AsyncMock(return_value=MagicMock(modified_count=5))
    repository = DropRepository({DROPS_COLLECTION: collection, STATE_COLLECTION: MagicMock()})
    end = START + timedelta(days=14)

    assert await repository.mark_outside_window(START, end, "outside_window", "event") == 5
    query, change = collection.update_many.await_args.args
    assert query == {
        "bingo_outcome": {"$exists": False},
        "$or": [{"received_at": {"$lt": START}}, {"received_at": {"$gt": end}}],
    }
    assert change["$set"]["bingo_outcome"] == "outside_window"

    collection.find.return_value.sort.return_value.limit.return_value.__aiter__.return_value = []
    await repository.unprocessed(10, START, end)
    assert collection.find.call_args.args[0] == {
        "bingo_outcome": {"$exists": False},
        "received_at": {"$gte": START, "$lte": end},
    }


async def relevance(deps: dict[str, AsyncMock]) -> Any:
    bingo = DropTrackerBingo(
        deps["drops"], deps["events"], deps["players"], deps["boards"], deps["submissions"]
    )
    return await bingo.relevance()


async def test_only_event_drops_of_event_players_for_board_items_are_kept(deps) -> None:  # type: ignore[no-untyped-def]
    """094: what the poller stores; the same rules the bingo applies."""
    keeps = await relevance(deps)

    assert keeps(drop(1, "Hydra's claw"))
    assert not keeps(drop(2, "Hydra's claw", player_name="Someone Else"))
    assert not keeps(drop(3, "Bones"))
    assert not keeps(drop(4, "Hydra's claw", received_at=START - timedelta(hours=1)))
    assert not keeps(drop(5, "Hydra's claw", received_at=START + timedelta(days=15)))


async def test_nothing_is_kept_without_an_active_event_or_published_board(deps) -> None:  # type: ignore[no-untyped-def]
    deps["events"].list.return_value = []
    assert not (await relevance(deps))(drop(1, "Hydra's claw"))

    deps["events"].list.return_value = [EVENT]
    deps["boards"].get_by_event.return_value = {**BOARD, "status": "draft"}
    assert not (await relevance(deps))(drop(1, "Hydra's claw"))


def restricted(*sources: str) -> dict[str, Any]:
    board = {**BOARD, "positions": [dict(slot) for slot in BOARD["positions"]]}
    hydra = board["positions"][0]
    hydra["card"] = {
        **hydra["card"],
        "drops": [{**hydra["card"]["drops"][0], "only_from": list(sources)}],
    }
    return board


async def test_a_drop_limited_to_some_sources_ignores_other_ones(deps) -> None:  # type: ignore[no-untyped-def]
    """103: a Gold ring for the DT2 card only counts when a DT2 boss dropped it."""
    deps["boards"].get_by_event.return_value = restricted("Alchemical Hydra", "Leviathan")

    counts = await run(
        deps,
        drop(1, "Hydra's claw"),
        drop(2, "Hydra's claw", npc="The Leviathan"),
        drop(3, "Hydra's claw", npc="Large salvage"),
        drop(4, "Hydra's claw", npc=None),
    )

    assert counts == {Outcome.CREATED: 2, Outcome.NO_CARD: 2}
    assert [document["droptracker_drop_id"] for document in inserted(deps)] == [1, 2]
    keeps = await relevance(deps)
    assert keeps(drop(5, "Hydra's claw")) and not keeps(
        drop(6, "Hydra's claw", npc="Large salvage")
    )


def test_card_drop_sources_are_trimmed_and_unique() -> None:
    from app.modules.tiles.schemas import AcceptedDrop

    accepted = AcceptedDrop(
        key="gold-ring",
        name="Gold ring",
        progress_weight=1,
        only_from=[" Vardorvis ", "vardorvis", "", "Duke  Sucellus"],
    )

    assert accepted.only_from == ["Vardorvis", "Duke Sucellus"]


def bingo_with(deps: dict[str, AsyncMock], completed: set[tuple[str, int]]) -> DropTrackerBingo:
    scoring = AsyncMock()
    scoring.completed_tiles.return_value = completed
    return DropTrackerBingo(
        deps["drops"], deps["events"], deps["players"], deps["boards"], deps["submissions"], scoring
    )


async def test_a_completed_tile_takes_no_more_drops(deps) -> None:  # type: ignore[no-untyped-def]
    """111: once the team completes a tile, DropTracker stops sending its drops; another tile
    the drop fits still gets it."""
    team = str(PLAYER["team_id"])
    deps["drops"].unprocessed.return_value = [drop(1, "Hydra's claw")]
    assert await bingo_with(deps, {(team, 1)}).process() == {Outcome.TILE_COMPLETE: 1}
    deps["submissions"].insert.assert_not_awaited()

    deps["drops"].unprocessed.return_value = [drop(2, "Dragon pickaxe", npc="Artio")]
    assert await bingo_with(deps, {(team, 4)}).process() == {Outcome.CREATED: 1}
    [document] = inserted(deps)
    assert document["position"] == 5 and "tile_options" not in document


async def test_a_drop_before_the_pre_verification_is_not_sent(deps) -> None:  # type: ignore[no-untyped-def]
    """111: the pre-verification is the starting point; earlier drops never count."""
    gated = {**BOARD, "positions": [dict(BOARD["positions"][0])]}
    gated["positions"][0]["card"] = {
        **gated["positions"][0]["card"],
        "requires_preverification": True,
    }
    deps["boards"].get_by_event.return_value = gated
    received = START + timedelta(days=1)

    assert await run(deps, drop(1, "Hydra's claw")) == {Outcome.BEFORE_PREVERIFICATION: 1}
    deps["submissions"].preverifications_sent.return_value = {
        (PLAYER["_id"], 1): received + timedelta(minutes=5)
    }
    assert await run(deps, drop(2, "Hydra's claw")) == {Outcome.BEFORE_PREVERIFICATION: 1}
    deps["submissions"].preverifications_sent.return_value = {
        (PLAYER["_id"], 1): received - timedelta(minutes=5)
    }
    assert await run(deps, drop(3, "Hydra's claw")) == {Outcome.CREATED: 1}
