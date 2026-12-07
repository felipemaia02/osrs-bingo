from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock

import pytest
from bson import ObjectId

from app.core.exceptions import AppException
from app.modules.submissions.duplicates import possible_duplicates
from app.modules.submissions.repository import OpenPreverificationExists
from app.modules.submissions.schemas import (
    DuplicateReason,
    RejectionReason,
    ReviewQueueQuery,
    SubmissionAccept,
    SubmissionKind,
    SubmissionReject,
    SubmissionStatus,
)
from tests.unit.test_submissions_service import (
    ADMIN,
    EVENT_ID,
    PLAYER_ID,
    PNG,
    TEAM_ID,
    USER,
    deps,  # noqa: F401  (fixture)
    event,
    player,
    submit,
)

AT = datetime(2026, 10, 25, 12, tzinfo=UTC)


def drop(minutes: int = 0, **changes: Any) -> dict[str, Any]:
    return {
        "_id": ObjectId(),
        "event_id": EVENT_ID,
        "team_id": TEAM_ID,
        "player_id": PLAYER_ID,
        "user_id": ObjectId(),
        "kind": "drop",
        "status": "pending",
        "position": 3,
        "row": 1,
        "column": 3,
        "card_id": "barrows",
        "card_revision": 1,
        "card_name": "Barrows",
        "requires_preverification": False,
        "drop_key": "ahrims-piece",
        "drop_name": "Ahrim's Piece (any)",
        "progress_weight": 1.0,
        "quantity": 1,
        "note": None,
        "screenshot_key": "k",
        "screenshot_type": "image/png",
        "submitted_at": AT + timedelta(minutes=minutes),
        **changes,
    }


def test_same_player_item_and_tile_within_30_minutes_is_a_possible_duplicate() -> None:
    manual = drop(0)
    automatic = drop(2, source="droptracker")
    later = drop(45, source="droptracker")  # 106: past the 30-minute window
    other_item = drop(1, drop_key="karils-piece")

    found = possible_duplicates([manual, later], [manual, automatic, later, other_item])

    assert found == {manual["_id"]: {str(automatic["_id"]): DuplicateReason.SAME_ITEM}}


def test_two_different_droptracker_drops_are_never_duplicates() -> None:
    """103: four salvages opened in a row are four real drops; the same drop is not."""
    first, second = drop(droptracker_drop_id=1), drop(2, droptracker_drop_id=2)
    manual = drop(3)

    found = possible_duplicates([first], [first, second, manual])

    assert found == {first["_id"]: {str(manual["_id"]): DuplicateReason.SAME_ITEM}}


def test_items_of_one_droptracker_drop_sent_by_hand_are_not_duplicates() -> None:
    """105: two Dragon metal sheets from one kill, each sent by hand and confirmed."""
    first, second = drop(droptracker_confirms=5), drop(1, droptracker_confirms=5)
    legacy = drop(2, droptracker_drop_id=5)  # merged before 105

    assert possible_duplicates([first], [first, second, legacy]) == {}


def test_the_exact_same_screenshot_on_one_tile_within_an_hour_is_flagged() -> None:
    first = drop(0, screenshot_sha256="abc", drop_key="other")
    copy = drop(25, screenshot_sha256="abc")

    assert possible_duplicates([copy], [first, copy]) == {
        copy["_id"]: {str(first["_id"]): DuplicateReason.SAME_SCREENSHOT}
    }


def test_the_same_screenshot_further_apart_only_asks_for_attention() -> None:
    """106: maybe the player got it again; the reviewer judges the image. One image can prove
    a drop on several tiles (a pet counts on the pet card and the boss card)."""
    first = drop(0, screenshot_sha256="abc")
    later = drop(300, screenshot_sha256="abc")
    other_tile = drop(5, screenshot_sha256="abc", position=7, drop_key="pet")

    assert possible_duplicates([later, other_tile], [first, later, other_tile]) == {
        later["_id"]: {str(first["_id"]): DuplicateReason.SCREENSHOT_SENT_BEFORE}
    }


def test_a_shared_image_among_several_is_flagged() -> None:
    """093: any image of one submission matching any image of another."""
    first = drop(0, screenshot_sha256="abc", more_screenshots=[{"sha256": "def"}])
    copy = drop(20, screenshot_sha256="xyz", more_screenshots=[{"sha256": "def"}])

    assert possible_duplicates([copy], [first, copy]) == {
        copy["_id"]: {str(first["_id"]): DuplicateReason.SAME_SCREENSHOT}
    }


async def test_manual_submissions_store_the_screenshot_hash(deps: dict[str, Any]) -> None:  # noqa: F811
    await submit(deps)

    document = deps["submissions"].insert.await_args.args[0]
    assert len(document["screenshot_sha256"]) == 64


async def test_queue_flags_duplicates_and_shows_accepted_latest_first(
    deps: dict[str, Any],  # noqa: F811
) -> None:
    manual, automatic = drop(0), drop(3, source="droptracker")
    deps["submissions"].page.return_value = ([manual, automatic], 2)
    deps["submissions"].open_drops.return_value = [manual, automatic]
    deps["submissions"].pending_counts.return_value = {}
    deps["players"].get_many.return_value = {PLAYER_ID: player()}
    deps["players"].ids_named_like.return_value = [PLAYER_ID]
    deps["service"]._teams.list.return_value = []

    queue = await deps["service"].queue(str(EVENT_ID), ReviewQueueQuery(), ADMIN)
    pair = queue.items[0].duplicates
    assert [(ref.id, ref.reason, ref.source) for ref in pair] == [
        (str(automatic["_id"]), DuplicateReason.SAME_ITEM, "droptracker")
    ]
    assert pair[0].player_name == "Holy Hal" and pair[0].status == SubmissionStatus.PENDING
    assert [ref.id for ref in queue.items[1].duplicates] == [str(manual["_id"])]

    await deps["service"].queue(
        str(EVENT_ID), ReviewQueueQuery(status=SubmissionStatus.ACCEPTED, q=" ahrim "), ADMIN
    )
    kwargs = deps["submissions"].page.await_args.kwargs
    assert kwargs["newest_first"] is True
    assert {"player_id": {"$in": [PLAYER_ID]}} in kwargs["extra"]["$or"]


async def test_queue_names_the_other_tiles_the_same_droptracker_drop_is_on(
    deps: dict[str, Any],  # noqa: F811
) -> None:
    """104: one drop counts on every card that accepts it; not a duplicate."""
    here = drop(source="droptracker", droptracker_drop_id=7)
    there = drop(
        source="droptracker",
        droptracker_drop_id=7,
        position=5,
        card_name="Dragons",
        status="accepted",
    )
    deps["submissions"].page.return_value = ([here], 1)
    deps["submissions"].open_drops.return_value = [here, there]
    deps["submissions"].by_droptracker_drops.return_value = [here, there]
    deps["submissions"].pending_counts.return_value = {}
    deps["players"].get_many.return_value = {PLAYER_ID: player()}
    deps["service"]._teams.list.return_value = []

    [item] = (await deps["service"].queue(str(EVENT_ID), ReviewQueueQuery(), ADMIN)).items

    assert [(ref.card_name, ref.status) for ref in item.also_on] == [
        ("Dragons", SubmissionStatus.ACCEPTED)
    ]
    assert item.duplicates == []
    deps["submissions"].by_droptracker_drops.assert_awaited_once_with(EVENT_ID, {7})


async def test_tile_history_lists_the_teams_other_drops_with_progress(
    deps: dict[str, Any],  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    current = drop(10)
    accepted = drop(5, status="accepted", source="droptracker")
    earlier = drop(-200, status="accepted", drop_key="karils-piece", drop_name="Karil's Piece")
    deps["submissions"].get.return_value = current
    deps["submissions"].tile_drops.return_value = [current, accepted, earlier]
    deps["players"].get_many.return_value = {PLAYER_ID: player()}
    deps["service"]._teams.get.return_value = {"_id": TEAM_ID, "name": "Saradomin"}
    progress = AsyncMock(return_value=(2.0, 12.0, False))
    monkeypatch.setattr("app.modules.submissions.service.ScoringService.tile_progress", progress)

    history = await deps["service"].tile_history(str(current["_id"]), ADMIN)

    assert (history.team_name, history.progress, history.requirement) == ("Saradomin", 2, 12)
    assert [item.id for item in history.items] == [str(accepted["_id"]), str(earlier["_id"])]
    assert history.items[0].same_item
    assert history.items[0].duplicate_reason == DuplicateReason.SAME_ITEM
    assert history.items[0].source == "droptracker"
    assert not history.items[1].same_item and history.items[1].duplicate_reason is None


async def test_accepted_submissions_can_be_reverted_while_the_event_is_active(
    deps: dict[str, Any],  # noqa: F811
) -> None:
    accepted = drop(0, status="accepted")
    deps["submissions"].get.return_value = accepted
    deps["submissions"].revert.return_value = {
        **accepted,
        "status": "rejected",
        "rejection_reason": "duplicate",
        "reverted_at": AT,
    }
    reason = SubmissionReject(reason=RejectionReason.DUPLICATE)

    result = await deps["service"].revert(str(accepted["_id"]), reason, ADMIN)

    assert result.status == SubmissionStatus.REJECTED and result.reverted_at == AT
    assert deps["submissions"].revert.await_args.args[1:4] == (
        ADMIN.id,
        ADMIN.username,
        RejectionReason.DUPLICATE,
    )


@pytest.mark.parametrize(
    ("status", "event_status", "message"),
    [
        ("pending", "active", "Only accepted"),
        ("accepted", "finished", "while the event is active"),
    ],
)
async def test_revert_needs_an_accepted_submission_of_an_active_event(
    deps: dict[str, Any],  # noqa: F811
    status: str,
    event_status: str,
    message: str,
) -> None:
    deps["submissions"].get.return_value = drop(0, status=status)
    deps["events"].get.return_value = event(event_status)

    with pytest.raises(AppException, match=message):
        await deps["service"].revert(
            "id", SubmissionReject(reason=RejectionReason.DUPLICATE), ADMIN
        )
    deps["submissions"].revert.assert_not_awaited()


async def test_admins_never_revert_their_own_submission(deps: dict[str, Any]) -> None:  # noqa: F811
    """054: only the admin's own submission is off limits, not the whole team."""
    deps["submissions"].get.return_value = {
        **drop(0, status="accepted"),
        "user_id": ObjectId(ADMIN.id),
    }

    with pytest.raises(AppException) as refused:
        await deps["service"].revert(
            "id", SubmissionReject(reason=RejectionReason.DUPLICATE), ADMIN
        )
    assert refused.value.status_code == 403
    deps["submissions"].revert.assert_not_awaited()


def rejected_drop(**changes: Any) -> dict[str, Any]:
    """A rejected Vorkath drop (position 1 of the test board)."""
    defaults: dict[str, Any] = {
        "status": "rejected",
        "position": 1,
        "drop_key": "vorkaths-head",
        "rejection_reason": "duplicate",
    }
    return drop(0, **{**defaults, **changes})


async def test_a_wrong_rejection_is_reverted_into_an_acceptance(
    deps: dict[str, Any],  # noqa: F811
) -> None:
    rejected = rejected_drop()
    deps["submissions"].get.return_value = rejected
    deps["submissions"].revert_rejection.return_value = {
        **rejected,
        "status": "accepted",
        "rejection_reason": None,
        "reverted_at": AT,
    }

    result = await deps["service"].revert_rejection(str(rejected["_id"]), ADMIN)

    assert result.status == SubmissionStatus.ACCEPTED and result.rejection_reason is None
    assert deps["submissions"].revert_rejection.await_args.args[1:] == (
        ADMIN.id,
        ADMIN.username,
        None,
    )


async def test_a_reverted_preverification_takes_its_gate_back(
    deps: dict[str, Any],  # noqa: F811
) -> None:
    rejected = rejected_drop(kind="preverification", position=2, drop_key=None)
    deps["submissions"].get.return_value = rejected
    deps["submissions"].revert_rejection.side_effect = OpenPreverificationExists

    with pytest.raises(AppException, match="another pending or accepted pre-verification"):
        await deps["service"].revert_rejection(str(rejected["_id"]), ADMIN)
    assert deps["submissions"].revert_rejection.await_args.args[3] == (f"{EVENT_ID}:{PLAYER_ID}:2")


@pytest.mark.parametrize(
    ("changes", "event_status", "message"),
    [
        ({"status": "accepted"}, "active", "Only rejected"),
        ({}, "finished", "while the event is active"),
        ({"drop_key": "gone"}, "active", "no longer on this card"),
        (
            {"position": 2, "requires_preverification": True, "drop_key": "x"},
            "active",
            "pre-verification for the card first",
        ),
    ],
)
async def test_reverting_a_rejection_keeps_the_acceptance_checks(
    deps: dict[str, Any],  # noqa: F811
    changes: dict[str, Any],
    event_status: str,
    message: str,
) -> None:
    deps["submissions"].get.return_value = rejected_drop(**changes)
    deps["events"].get.return_value = event(event_status)

    with pytest.raises(AppException, match=message):
        await deps["service"].revert_rejection("id", ADMIN)
    deps["submissions"].revert_rejection.assert_not_awaited()


async def test_admins_never_accept_again_their_own_rejected_submission(
    deps: dict[str, Any],  # noqa: F811
) -> None:
    deps["submissions"].get.return_value = rejected_drop(user_id=ObjectId(ADMIN.id))

    with pytest.raises(AppException) as refused:
        await deps["service"].revert_rejection("id", ADMIN)
    assert refused.value.status_code == 403
    deps["submissions"].revert_rejection.assert_not_awaited()


async def test_tile_history_puts_the_likely_pair_first(
    deps: dict[str, Any],  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """099: the entry the warning is about comes before the rest of the history."""
    current = drop(10)
    newer_other = drop(30, status="accepted", drop_key="karils-piece")
    twin = drop(8, status="accepted", source="droptracker")
    deps["submissions"].get.return_value = current
    deps["submissions"].tile_drops.return_value = [newer_other, current, twin]
    deps["players"].get_many.return_value = {PLAYER_ID: player()}
    deps["service"]._teams.get.return_value = {"_id": TEAM_ID, "name": "Saradomin"}
    progress = AsyncMock(return_value=(2.0, 12.0, False))
    monkeypatch.setattr("app.modules.submissions.service.ScoringService.tile_progress", progress)

    history = await deps["service"].tile_history(str(current["_id"]), ADMIN)

    assert [item.id for item in history.items] == [str(twin["_id"]), str(newer_other["_id"])]


def automatic_vorkath(minutes_ago: int, **changes: Any) -> dict[str, Any]:
    """A DropTracker drop matching the default manual submission of the service tests."""
    return drop(
        0,
        source="droptracker",
        position=1,
        drop_key="skeletal-visage",
        submitted_at=datetime.now(UTC) - timedelta(minutes=minutes_ago),
        screenshot_key="",
        screenshot_url=None,
        **changes,
    )


async def test_a_manual_drop_that_droptracker_already_sent_asks_first(
    deps: dict[str, Any],  # noqa: F811
) -> None:
    """099: the player chooses: attach a screenshot to it, or confirm it's another drop."""
    twin = automatic_vorkath(20)
    deps["submissions"].open_drops.return_value = [twin]

    with pytest.raises(AppException) as asked:
        await submit(deps)

    assert asked.value.status_code == 409
    assert asked.value.detail == "DropTracker already sent this drop"
    assert asked.value.extra["automatic"]["id"] == str(twin["_id"])
    assert asked.value.extra["automatic"]["screenshot_count"] == 0
    deps["submissions"].insert.assert_not_awaited()


async def test_a_confirmed_new_drop_or_an_old_twin_is_sent(
    deps: dict[str, Any],  # noqa: F811
) -> None:
    deps["submissions"].open_drops.return_value = [automatic_vorkath(20)]
    await deps["service"].submit(
        str(EVENT_ID),
        USER,
        SubmissionKind.DROP,
        1,
        "skeletal-visage",
        None,
        [PNG],
        new_drop_confirmed=True,
    )
    deps["submissions"].open_drops.return_value = [automatic_vorkath(90)]
    await submit(deps)

    assert deps["submissions"].insert.await_count == 2


OPTIONS = [
    {"position": 1, "drop_key": "skeletal-visage"},
    {"position": 2, "drop_key": "skeletal-visage"},
]


def undecided(**changes: Any) -> dict[str, Any]:
    """110: a DropTracker drop that fits two main-board tiles, queued on the first one."""
    fields: dict[str, Any] = {
        "source": "droptracker",
        "droptracker_drop_id": 9,
        "position": 1,
        "card_name": "Vorkath",
        "drop_key": "skeletal-visage",
        "tile_options": OPTIONS,
    }
    return drop(**(fields | changes))


def test_a_drop_waiting_for_its_tile_is_compared_on_every_tile_it_fits() -> None:
    automatic = undecided()
    manual = drop(5, position=2, drop_key="skeletal-visage")

    assert possible_duplicates([manual], [automatic, manual]) == {
        manual["_id"]: {str(automatic["_id"]): DuplicateReason.SAME_ITEM}
    }


async def test_a_manual_drop_on_any_tile_of_a_waiting_drop_asks_first(
    deps: dict[str, Any],  # noqa: F811
) -> None:
    waiting = undecided(submitted_at=datetime.now(UTC) - timedelta(minutes=10), position=2)
    deps["submissions"].open_drops.return_value = [waiting]

    with pytest.raises(AppException, match="DropTracker already sent this drop"):
        await submit(deps, position=1)


async def test_queue_lists_the_tiles_a_drop_fits(deps: dict[str, Any]) -> None:  # noqa: F811
    automatic = undecided()
    deps["submissions"].page.return_value = ([automatic], 1)
    deps["submissions"].open_drops.return_value = [automatic]
    deps["submissions"].pending_counts.return_value = {}
    deps["submissions"].preverification_statuses.return_value = {(PLAYER_ID, 2): "accepted"}
    deps["players"].get_many.return_value = {PLAYER_ID: player()}
    deps["service"]._teams.list.return_value = []

    queue = await deps["service"].queue(str(EVENT_ID), ReviewQueueQuery(), ADMIN)

    options = queue.items[0].tile_options
    assert [(item.position, item.card_name) for item in options] == [
        (1, "Vorkath"),
        (2, "Theatre of Blood"),
    ]
    assert options[1].requires_preverification
    assert options[1].preverification_status == SubmissionStatus.ACCEPTED
    asked = deps["submissions"].preverification_statuses.await_args.args[1]
    assert (PLAYER_ID, 2) in asked


async def test_accepting_on_the_picked_tile_moves_the_drop_there(
    deps: dict[str, Any],  # noqa: F811
) -> None:
    automatic = undecided(user_id=ObjectId())
    deps["submissions"].get.return_value = automatic
    deps["submissions"].review.return_value = {**automatic, "status": "accepted"}

    # Theatre of Blood needs the player's pre-verification first.
    with pytest.raises(AppException, match="pre-verification"):
        await deps["service"].accept(str(automatic["_id"]), ADMIN, SubmissionAccept(position=2))
    deps["submissions"].preverification_statuses.return_value = {(PLAYER_ID, 2): "accepted"}

    await deps["service"].accept(str(automatic["_id"]), ADMIN, SubmissionAccept(position=2))

    tile = deps["submissions"].review.await_args.args[6]
    assert tile["position"] == 2 and tile["card_name"] == "Theatre of Blood"
    assert tile["column"] == 2 and tile["requires_preverification"] is True

    with pytest.raises(AppException, match="can't count on that tile"):
        await deps["service"].accept(str(automatic["_id"]), ADMIN, SubmissionAccept(position=3))
