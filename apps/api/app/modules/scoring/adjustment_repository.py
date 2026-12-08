from datetime import UTC, datetime
from typing import cast

from bson import ObjectId
from bson.errors import InvalidId
from motor.motor_asyncio import AsyncIOMotorDatabase
from pymongo import ReturnDocument

from app.modules.scoring.models import ProgressAdjustmentDocument

ADJUSTMENTS_COLLECTION = "progress_adjustments"


class AdjustmentRepository:
    """Manual progress on a team's tile (feature 114)."""

    def __init__(self, database: AsyncIOMotorDatabase) -> None:  # type: ignore[type-arg]
        self._collection = database[ADJUSTMENTS_COLLECTION]

    async def insert(self, document: ProgressAdjustmentDocument) -> None:
        await self._collection.insert_one(document)

    async def active(self, event_id: ObjectId) -> list[ProgressAdjustmentDocument]:
        """What scoring counts, oldest first."""
        cursor = self._collection.find(
            {"event_id": event_id, "removed_at": {"$exists": False}}
        ).sort("_id", 1)
        return cast(list[ProgressAdjustmentDocument], await cursor.to_list(length=None))

    async def for_team(
        self, event_id: ObjectId, team_id: ObjectId
    ) -> list[ProgressAdjustmentDocument]:
        """A team's active adjustments, newest first."""
        cursor = self._collection.find(
            {"event_id": event_id, "team_id": team_id, "removed_at": {"$exists": False}}
        ).sort("_id", -1)
        return cast(list[ProgressAdjustmentDocument], await cursor.to_list(length=None))

    async def get(self, adjustment_id: str) -> ProgressAdjustmentDocument | None:
        try:
            object_id = ObjectId(adjustment_id)
        except InvalidId:
            return None
        return cast(
            ProgressAdjustmentDocument | None,
            await self._collection.find_one({"_id": object_id}),
        )

    async def remove(
        self, adjustment_id: ObjectId, actor_id: str
    ) -> ProgressAdjustmentDocument | None:
        """Stops counting it; None when it was already removed."""
        return cast(
            ProgressAdjustmentDocument | None,
            await self._collection.find_one_and_update(
                {"_id": adjustment_id, "removed_at": {"$exists": False}},
                {"$set": {"removed_at": datetime.now(UTC), "removed_by": actor_id}},
                return_document=ReturnDocument.AFTER,
            ),
        )
