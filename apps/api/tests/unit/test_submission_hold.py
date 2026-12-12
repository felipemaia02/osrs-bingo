"""Feature 119: a submission on hold stays pending; reviewers decide it later."""

from typing import Any
from unittest.mock import AsyncMock, MagicMock

import pytest
from bson import ObjectId

from app.core.exceptions import AppException
from app.modules.submissions.repository import OpenPreverificationExists, SubmissionRepository
from app.modules.submissions.schemas import SubmissionHold, SubmissionStatus
from tests.unit.test_submission_duplicates import AT, drop
from tests.unit.test_submissions_service import (
    ADMIN,
    EVENT_ID,
    PLAYER_ID,
    deps,  # noqa: F401  (fixture)
    event,
)

HOLD = SubmissionHold(note="  waiting for the  gold ring ruling ")


def held(**changes: Any) -> dict[str, Any]:
    return drop(held_at=AT, held_by=ADMIN.id, held_by_name="felps_", hold_note="why", **changes)


def test_the_hold_note_is_optional_and_tidied() -> None:
    assert HOLD.note == "waiting for the gold ring ruling"
    assert SubmissionHold(note="   ").note is None
    assert SubmissionHold().note is None


async def test_a_pending_submission_goes_on_hold(deps: dict[str, Any]) -> None:  # noqa: F811
    pending = drop()
    deps["submissions"].get.return_value = pending
    deps["submissions"].hold.return_value = held(_id=pending["_id"])

    result = await deps["service"].hold(str(pending["_id"]), HOLD, ADMIN)

    assert result.status == SubmissionStatus.PENDING
    assert (result.held_at, result.held_by_name, result.hold_note) == (AT, "felps_", "why")
    assert deps["submissions"].hold.await_args.args == (
        pending["_id"],
        ADMIN.id,
        ADMIN.username,
        "waiting for the gold ring ruling",
    )


@pytest.mark.parametrize(
    ("document", "message"),
    [
        (held(), "already on hold"),
        (drop(status="accepted"), "already reviewed"),
        (drop(user_id=ObjectId(ADMIN.id)), "your own submission"),
    ],
)
async def test_hold_needs_a_pending_submission_not_held_and_not_own(
    deps: dict[str, Any],  # noqa: F811
    document: dict[str, Any],
    message: str,
) -> None:
    deps["submissions"].get.return_value = document
    with pytest.raises(AppException, match=message):
        await deps["service"].hold("id", HOLD, ADMIN)
    deps["submissions"].hold.assert_not_awaited()


async def test_release_takes_a_held_submission_back_to_pending(
    deps: dict[str, Any],  # noqa: F811
) -> None:
    deps["submissions"].get.return_value = drop()
    with pytest.raises(AppException, match="isn't on hold"):
        await deps["service"].release("id", ADMIN)

    document = held()
    deps["submissions"].get.return_value = document
    deps["submissions"].release.return_value = drop(_id=document["_id"])
    result = await deps["service"].release("id", ADMIN)
    assert result.held_at is None
    deps["submissions"].release.assert_awaited_once_with(document["_id"])


@pytest.mark.parametrize("decided", ["accepted", "rejected"])
async def test_admins_put_a_decided_drop_back_on_hold(
    deps: dict[str, Any],  # noqa: F811
    decided: str,
) -> None:
    document = drop(status=decided, reviewer_name="Someone")
    deps["submissions"].get.return_value = document
    deps["submissions"].revert_to_hold.return_value = held(_id=document["_id"], reverted_at=AT)

    result = await deps["service"].revert_to_hold("id", HOLD, ADMIN)

    assert result.status == SubmissionStatus.PENDING and result.held_at == AT
    assert deps["submissions"].revert_to_hold.await_args.args == (
        document["_id"],
        SubmissionStatus(decided),
        ADMIN.id,
        ADMIN.username,
        "waiting for the gold ring ruling",
        None,
    )


async def test_a_rejected_preverification_on_hold_takes_its_slot_back(
    deps: dict[str, Any],  # noqa: F811
) -> None:
    document = drop(status="rejected", kind="preverification", position=2, drop_key=None)
    deps["submissions"].get.return_value = document
    deps["submissions"].revert_to_hold.side_effect = OpenPreverificationExists

    with pytest.raises(AppException, match="another pending or accepted pre-verification"):
        await deps["service"].revert_to_hold("id", HOLD, ADMIN)
    assert deps["submissions"].revert_to_hold.await_args.args[5] == f"{EVENT_ID}:{PLAYER_ID}:2"


@pytest.mark.parametrize(
    ("changes", "event_status", "message"),
    [
        ({}, "active", "Only accepted or rejected"),
        ({"status": "accepted"}, "finished", "while the event is active"),
        ({"status": "accepted", "user_id": ObjectId(ADMIN.id)}, "active", "your own"),
    ],
)
async def test_putting_back_on_hold_needs_a_decision_an_active_event_and_another_admin(
    deps: dict[str, Any],  # noqa: F811
    changes: dict[str, Any],
    event_status: str,
    message: str,
) -> None:
    deps["submissions"].get.return_value = drop(**changes)
    deps["events"].get.return_value = event(event_status)
    with pytest.raises(AppException, match=message):
        await deps["service"].revert_to_hold("id", HOLD, ADMIN)
    deps["submissions"].revert_to_hold.assert_not_awaited()


async def test_deciding_clears_the_hold_and_counts_split_pending_from_held() -> None:
    collection = MagicMock()
    collection.find_one_and_update = AsyncMock(return_value=None)
    collection.aggregate.return_value.__aiter__.return_value = []
    repository = SubmissionRepository({"submissions": collection})

    await repository.review(ObjectId(), SubmissionStatus.ACCEPTED, ADMIN.id, ADMIN.username)
    unset = collection.find_one_and_update.await_args.args[1]["$unset"]
    assert {"held_at", "held_by", "held_by_name", "hold_note", "tile_options"} <= set(unset)

    await repository.pending_counts(EVENT_ID, held=True)
    assert collection.aggregate.call_args.args[0][0]["$match"]["held_at"] == {"$exists": True}
    await repository.pending_counts(EVENT_ID, held=False)
    assert collection.aggregate.call_args.args[0][0]["$match"]["held_at"] == {"$exists": False}
    await repository.pending_counts(EVENT_ID)
    assert "held_at" not in collection.aggregate.call_args.args[0][0]["$match"]
