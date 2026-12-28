"""Background loop that keeps pulling the clan's drops around an event (feature 135)."""

import asyncio
import contextlib
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from app.core.config import Settings
from app.core.logging import get_logger, log_event
from app.modules.droptracker.bingo import DropTrackerBingo
from app.modules.droptracker.client import DropTrackerError
from app.modules.droptracker.repository import DropRepository
from app.modules.droptracker.service import DropTrackerService
from app.modules.droptracker.window import EventWindows

logger = get_logger(__name__)
LEASE_FACTOR = 2


class DropTrackerPoller:
    def __init__(
        self,
        service: DropTrackerService,
        drops: DropRepository,
        settings: Settings,
        windows: EventWindows,
        bingo: DropTrackerBingo,
    ):
        self._service = service
        self._drops = drops
        self._windows = windows
        self._bingo = bingo
        self._interval = settings.droptracker_poll_seconds
        self._owner = uuid4().hex
        self._task: asyncio.Task[None] | None = None
        # Unknown until the first cycle, so that one is always logged.
        self._polling: bool | None = None

    def start(self) -> None:
        self._task = asyncio.create_task(self._run(), name="droptracker-poller")
        log_event(logger, 20, "droptracker_poller_started", interval=self._interval)

    async def stop(self) -> None:
        if self._task is None:
            return
        self._task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await self._task
        log_event(logger, 20, "droptracker_poller_stopped")

    async def _run(self) -> None:
        while True:
            wait = self._interval
            try:
                lease = timedelta(seconds=self._interval * LEASE_FACTOR)
                if await self._drops.acquire_lease(self._owner, lease):
                    await self.run_cycle(datetime.now(UTC))
            except DropTrackerError as exc:
                # The message never contains the key (it travels only in a header).
                log_event(logger, 30, "droptracker_poll_failed", status=exc.status, error=str(exc))
                wait = max(wait, exc.retry_after or 0)
            except Exception as exc:  # keep polling whatever happens; the API must not crash
                log_event(logger, 40, "droptracker_poll_crashed", error=type(exc).__name__)
            await asyncio.sleep(wait)

    async def run_cycle(self, now: datetime) -> None:
        """Requests and processes the drops, only while an event wants them (feature 135)."""
        window = await self._windows.current(now)
        self._log_change(window is not None)
        if window is None:
            return
        # Only the bingo's drops are stored (feature 094).
        result = await self._service.poll_once(await self._bingo.relevance(window), now)
        log_event(
            logger, 20, "droptracker_poll_succeeded", fetched=result.fetched, added=result.added
        )
        outcomes = await self._bingo.process(window)
        log_event(logger, 20, "droptracker_bingo_processed", **outcomes)

    def _log_change(self, polling: bool) -> None:
        if polling != self._polling:
            self._polling = polling
            log_event(logger, 20, "droptracker_polling_changed", polling=polling)
