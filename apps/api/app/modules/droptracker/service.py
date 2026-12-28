"""Phase 1 of the DropTracker integration (feature 029): observe the clan's drops.

Never touches events, submissions or scores (BR-001).
"""

import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from app.core.config import Settings
from app.modules.droptracker.bingo import DropFilter
from app.modules.droptracker.client import PAGE_SIZE, DropTrackerClient, DropTrackerError
from app.modules.droptracker.repository import DropRepository
from app.modules.droptracker.schemas import DropPage, DropQuery, DropRecord, DropTrackerStatus
from app.modules.droptracker.window import EventWindow, EventWindows, PollingReason

# The export API pages by offset up to 100,000 rows.
MAX_PAGES = 200


@dataclass(frozen=True)
class PollResult:
    fetched: int
    # Stored: only the drops the bingo can use (feature 094), not seen before.
    added: int


class DropTrackerService:
    def __init__(
        self, drops: DropRepository, client: DropTrackerClient | None, settings: Settings
    ) -> None:
        self._drops = drops
        self._client = client
        self._settings = settings

    async def poll_once(self, keep: DropFilter, now: datetime | None = None) -> PollResult:
        """Fetches the last `droptracker_lookback_minutes` of drops and stores the new ones `keep`
        accepts (feature 094). The export publishes drops late, so every poll rereads the whole
        window instead of continuing from the newest drop seen (feature 098); drop_id dedupes."""
        if self._client is None:
            raise DropTrackerError(None, "DropTracker key is not configured")
        end = now or datetime.now(UTC)
        start = end - timedelta(minutes=self._settings.droptracker_lookback_minutes)
        state = await self._drops.state() or {}
        newest = self._utc(state.get("newest_received_at"))
        fetched = added = 0
        try:
            for page in range(MAX_PAGES):
                rows = await self._client.drops_page(start, end, page * PAGE_SIZE)
                documents = [self._document(row, end) for row in rows]
                fetched += len(documents)
                added += await self._drops.store([doc for doc in documents if keep(doc)])
                newest = max([newest, *(doc["received_at"] for doc in documents)], key=self._key)
                if len(rows) < PAGE_SIZE:
                    break
        except DropTrackerError as exc:
            await self._drops.save_state({"last_poll_at": end, "last_error": str(exc)})
            raise
        await self._drops.save_state(
            {
                "last_poll_at": end,
                "last_success_at": end,
                "last_error": None,
                "last_added": added,
                "newest_received_at": newest,
            }
        )
        return PollResult(fetched=fetched, added=added)

    async def status(self, windows: EventWindows, now: datetime | None = None) -> DropTrackerStatus:
        state = await self._drops.state() or {}
        reason, window = await self._polling(windows, now or datetime.now(UTC))
        return DropTrackerStatus(
            ingest_enabled=self._settings.droptracker_ingest_enabled,
            bingo_enabled=self._settings.droptracker_bingo_enabled,
            group_id=self._settings.droptracker_group_id,
            poll_seconds=self._settings.droptracker_poll_seconds,
            key_configured=bool(self._settings.droptracker_api_key.get_secret_value()),
            polling=window is not None,
            polling_reason=reason,
            polling_until=window.until if window else None,
            last_poll_at=self._utc(state.get("last_poll_at")),
            last_success_at=self._utc(state.get("last_success_at")),
            last_error=state.get("last_error"),
            newest_received_at=self._utc(state.get("newest_received_at")),
            last_added=state.get("last_added"),
            stored_drops=await self._drops.count(),
            bingo_outcomes=await self._drops.outcome_counts(),
        )

    async def _polling(
        self, windows: EventWindows, now: datetime
    ) -> tuple[PollingReason, EventWindow | None]:
        """Why drops are being requested or not; the window only while they are (feature 135)."""
        if not self._settings.droptracker_ingest_enabled:
            return PollingReason.INGEST_DISABLED, None
        if not self._settings.droptracker_api_key.get_secret_value():
            return PollingReason.KEY_MISSING, None
        if not self._settings.droptracker_bingo_enabled:
            return PollingReason.BINGO_DISABLED, None
        window = await windows.current(now)
        return (window.reason(now), window) if window else (PollingReason.NO_EVENT, None)

    async def drops(self, query: DropQuery) -> DropPage:
        filters: dict[str, Any] = {}
        for field, value in (
            ("player_name", query.player),
            ("npc_name", query.npc),
            ("item_name", query.item),
        ):
            if value.strip():
                filters[field] = {"$regex": re.escape(value.strip()), "$options": "i"}
        if query.min_value:
            filters["total_value"] = {"$gte": query.min_value}
        rows, total = await self._drops.page(filters, query.offset, query.limit)
        return DropPage(
            items=[
                DropRecord(
                    **{
                        **row,
                        "received_at": self._utc(row["received_at"]),
                        "ingested_at": self._utc(row["ingested_at"]),
                    }
                )
                for row in rows
            ],
            total=total,
            offset=query.offset,
            limit=query.limit,
        )

    def _document(self, row: dict[str, Any], ingested_at: datetime) -> dict[str, Any]:
        received_at = datetime.fromtimestamp(int(row["received_at"]), UTC)
        return {
            "drop_id": int(row["drop_id"]),
            "player_id": row.get("player_id"),
            "player_name": row.get("player_name") or "",
            "npc_id": row.get("npc_id"),
            "npc_name": row.get("npc_name"),
            "item_id": row.get("item_id"),
            "item_name": row.get("item_name") or "",
            "quantity": int(row.get("quantity") or 1),
            "value_each": row.get("value_each"),
            "total_value": row.get("total_value"),
            "received_at": received_at,
            "image_url": row.get("image_url"),
            "ingested_at": ingested_at,
            # TTL index on this field removes raw drops after the retention period.
            "expires_at": received_at + timedelta(days=self._settings.droptracker_retention_days),
        }

    @staticmethod
    def _utc(moment: datetime | None) -> datetime | None:
        if moment is None:
            return None
        return moment if moment.tzinfo else moment.replace(tzinfo=UTC)

    @staticmethod
    def _key(moment: datetime | None) -> datetime:
        return moment or datetime.min.replace(tzinfo=UTC)
