"""Feature 135: DropTracker is only asked for drops around an event."""

from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import AsyncMock, MagicMock

import pytest
from bson import ObjectId
from pydantic import SecretStr

from app import main
from app.core.config import Settings
from app.modules.droptracker.bingo import DropTrackerBingo, Outcome
from app.modules.droptracker.poller import DropTrackerPoller
from app.modules.droptracker.service import DropTrackerService, PollResult
from app.modules.droptracker.window import EventWindows, PollingReason
from app.modules.events.repository import EventRepository

START = datetime(2026, 12, 1, tzinfo=UTC)
END = START + timedelta(days=14)
GRACE = timedelta(hours=3)
MINUTE = timedelta(minutes=1)
BOARD = {"status": "published", "positions": []}
SETTINGS = Settings(
    droptracker_api_key=SecretStr("k"),
    droptracker_ingest_enabled=True,
    droptracker_bingo_enabled=True,
    droptracker_lookback_minutes=180,
)


def event(status: str = "active", **extra: Any) -> dict[str, Any]:
    return {
        "_id": ObjectId(),
        "status": status,
        "start_at": START,
        "end_at": END,
        "updated_at": END,
        **extra,
    }


def windows(*events: dict[str, Any], board: dict[str, Any] | None = BOARD) -> EventWindows:
    """Applies the same date filter and order as the repository's query."""

    async def started(now: datetime, ending_after: datetime) -> list[dict[str, Any]]:
        found = [e for e in events if e["start_at"] <= now and e["end_at"] >= ending_after]
        return sorted(found, key=lambda e: e["start_at"], reverse=True)

    repository, boards = AsyncMock(), AsyncMock()
    repository.started_and_ending_after.side_effect = started
    boards.get_by_event.return_value = board
    return EventWindows(repository, boards, SETTINGS)


async def test_an_event_wants_drops_from_its_start_until_the_grace_period_ends() -> None:
    subject = windows(event())

    assert await subject.current(START - MINUTE) is None
    running = await subject.current(START)
    assert running is not None and running.reason(START) == PollingReason.EVENT_RUNNING
    assert (running.start, running.end, running.until) == (START, END, END + GRACE)
    late = await subject.current(END + GRACE)
    assert late is not None and late.reason(END + GRACE) == PollingReason.GRACE_PERIOD
    # AC-005: nobody finished it, and the requests still stop.
    assert await subject.current(END + GRACE + MINUTE) is None


async def test_finishing_early_moves_the_end_and_finishing_late_does_not() -> None:
    early = END - timedelta(days=2)
    window = await windows(event("finished", finished_at=early)).current(early + MINUTE)
    assert window is not None and window.end == early and window.until == early + GRACE
    assert (
        await windows(event("finished", finished_at=early)).current(early + GRACE + MINUTE) is None
    )

    late = END + timedelta(hours=1)
    window = await windows(event("finished", finished_at=late)).current(late)
    assert window is not None and window.end == END


async def test_an_event_finished_before_the_finish_time_was_recorded_uses_the_last_update() -> None:
    updated = END - timedelta(days=1)
    window = await windows(event("finished", updated_at=updated)).current(updated)
    assert window is not None and window.end == updated


async def test_no_window_without_a_published_board_or_when_finished_before_the_start() -> None:
    assert await windows(event(), board=None).current(START) is None
    assert await windows(event(), board={**BOARD, "status": "draft"}).current(START) is None
    unstarted = event("finished", finished_at=START - timedelta(days=1))
    assert await windows(unstarted).current(START + MINUTE) is None


async def test_dates_read_from_mongo_without_a_timezone_are_utc() -> None:
    subject = AsyncMock()
    subject.started_and_ending_after.return_value = [
        event(start_at=START.replace(tzinfo=None), end_at=END.replace(tzinfo=None))
    ]
    boards = AsyncMock()
    boards.get_by_event.return_value = BOARD
    window = await EventWindows(subject, boards, SETTINGS).current(START)
    assert window is not None and window.end == END


async def test_a_started_event_wins_over_the_previous_ones_grace_period() -> None:
    previous = event("finished", finished_at=END)
    following = event(start_at=END + timedelta(hours=1), end_at=END + timedelta(days=14))
    subject = windows(previous, following)

    before = await subject.current(END + MINUTE)
    after = await subject.current(END + timedelta(hours=1))
    assert before is not None and before.event is previous
    assert after is not None and after.event is following


async def test_the_repository_reads_only_events_around_now() -> None:
    collection = MagicMock()
    collection.find.return_value.sort.return_value.__aiter__.return_value = [event()]
    repository = EventRepository({"events": collection})  # type: ignore[arg-type]

    assert len(await repository.started_and_ending_after(END, END - GRACE)) == 1
    assert collection.find.call_args.args[0] == {
        "status": {"$in": ["active", "finished"]},
        "start_at": {"$lte": END},
        "end_at": {"$gte": END - GRACE},
    }


async def test_the_poller_requests_drops_only_inside_the_window() -> None:
    service, bingo = AsyncMock(), AsyncMock()
    service.poll_once.return_value = PollResult(fetched=1, added=1)
    bingo.process.return_value = {}
    poller = DropTrackerPoller(service, AsyncMock(), SETTINGS, windows(event()), bingo)

    await poller.run_cycle(START - MINUTE)
    service.poll_once.assert_not_awaited()
    bingo.process.assert_not_awaited()

    await poller.run_cycle(START)
    service.poll_once.assert_awaited_once()
    bingo.process.assert_awaited_once()

    await poller.run_cycle(END + GRACE + MINUTE)
    service.poll_once.assert_awaited_once()


async def test_after_the_finish_only_drops_received_before_it_become_submissions() -> None:
    finish = END - timedelta(days=1)
    card = {
        "card_id": "c",
        "card_revision": 1,
        "name": "Hydra",
        "drops": [{"key": "claw", "name": "Claw", "progress_weight": 1}],
    }
    board = {**BOARD, "positions": [{"position": 1, "row": 1, "column": 1, "card": card}]}
    player = {
        "_id": ObjectId(),
        "user_id": ObjectId(),
        "team_id": ObjectId(),
        "display_name": "Hepo",
    }
    base = {"drop_id": 1, "player_name": "Hepo", "item_name": "Claw", "quantity": 1}
    before = {**base, "received_at": finish - MINUTE}
    after = {**base, "drop_id": 2, "received_at": finish + MINUTE}
    drops, players, submissions = AsyncMock(), AsyncMock(), AsyncMock()
    players.approved_with_team.return_value = [player]
    drops.mark_outside_window.return_value = 0
    drops.unprocessed.return_value = [before]
    submissions.unconfirmed_manual_drops.return_value = []
    submissions.preverifications_sent.return_value = {}
    submissions.insert.return_value = True
    bingo = DropTrackerBingo(drops, players, submissions)
    window = await windows(event("finished", finished_at=finish), board=board).current(
        finish + timedelta(hours=1)
    )
    assert window is not None

    keeps = await bingo.relevance(window)
    assert keeps(before) and not keeps(after)
    assert await bingo.process(window) == {Outcome.CREATED: 1}
    assert submissions.insert.await_args.args[0]["status"] == "pending"


@pytest.mark.parametrize(
    ("changes", "now", "reason", "until"),
    [
        ({}, START, "event_running", END + GRACE),
        ({}, END + MINUTE, "grace_period", END + GRACE),
        ({}, START - MINUTE, "no_event", None),
        ({"droptracker_ingest_enabled": False}, START, "ingest_disabled", None),
        ({"droptracker_bingo_enabled": False}, START, "bingo_disabled", None),
        ({"droptracker_api_key": SecretStr("")}, START, "key_missing", None),
    ],
)
async def test_the_status_says_whether_and_why_drops_are_requested(
    changes: dict[str, Any], now: datetime, reason: str, until: datetime | None
) -> None:
    drops = AsyncMock()
    drops.state.return_value = None
    drops.count.return_value = 0
    drops.outcome_counts.return_value = {}
    service = DropTrackerService(drops, None, SETTINGS.model_copy(update=changes))

    status = await service.status(windows(event()), now)

    assert status.polling_reason == reason and status.polling_until == until
    assert status.polling is (until is not None)


@pytest.mark.parametrize(
    "changes",
    [
        {"droptracker_ingest_enabled": False},
        {"droptracker_bingo_enabled": False},
        {"droptracker_api_key": SecretStr("")},
    ],
)
def test_the_poller_does_not_start_with_a_switch_off(
    changes: dict[str, Any], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(main, "settings", SETTINGS.model_copy(update=changes))
    assert main.start_droptracker(MagicMock()) is None
