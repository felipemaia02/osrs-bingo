"""When DropTracker is asked for drops (feature 135): while an event runs, plus a grace period
for the drops it publishes late."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from enum import StrEnum

from app.core.config import Settings
from app.modules.boards.models import BoardDocument
from app.modules.boards.repository import BoardRepository
from app.modules.boards.schemas import BoardStatus
from app.modules.events.models import EventDocument, finished_at
from app.modules.events.repository import EventRepository
from app.modules.events.schemas import EventStatus


class PollingReason(StrEnum):
    EVENT_RUNNING = "event_running"
    GRACE_PERIOD = "grace_period"
    NO_EVENT = "no_event"
    INGEST_DISABLED = "ingest_disabled"
    BINGO_DISABLED = "bingo_disabled"
    KEY_MISSING = "key_missing"


def as_utc(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def effective_end(event: EventDocument) -> datetime:
    """The planned end, or when an admin finished the event if that was earlier."""
    end, finished = as_utc(event["end_at"]), finished_at(event)
    return min(end, as_utc(finished)) if finished else end


@dataclass(frozen=True)
class EventWindow:
    """The event whose drops are wanted now. Drops count from `start` to `end`; requests go on
    until `until`."""

    event: EventDocument
    board: BoardDocument
    start: datetime
    end: datetime
    until: datetime

    def reason(self, now: datetime) -> PollingReason:
        return PollingReason.EVENT_RUNNING if now <= self.end else PollingReason.GRACE_PERIOD


class EventWindows:
    def __init__(
        self, events: EventRepository, boards: BoardRepository, settings: Settings
    ) -> None:
        self._events = events
        self._boards = boards
        # Every poll rereads this much, so drops published this late are still seen (098).
        self._grace = timedelta(minutes=settings.droptracker_lookback_minutes)

    async def current(self, now: datetime) -> EventWindow | None:
        candidates = await self._events.started_and_ending_after(now, now - self._grace)
        # A running event wins over the grace period of the previous one (BR-004).
        candidates.sort(key=lambda event: event["status"] != EventStatus.ACTIVE)
        for event in candidates:
            start, end = as_utc(event["start_at"]), effective_end(event)
            if end < start or now > end + self._grace:
                continue
            board = await self._boards.get_by_event(str(event["_id"]))
            if board is not None and board["status"] == BoardStatus.PUBLISHED:
                return EventWindow(event, board, start, end, end + self._grace)
        return None
