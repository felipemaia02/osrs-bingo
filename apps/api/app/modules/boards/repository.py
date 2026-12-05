from datetime import UTC, datetime
from typing import Any, cast

from bson import ObjectId
from bson.errors import InvalidId
from motor.motor_asyncio import AsyncIOMotorDatabase
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.modules.boards.models import BoardDocument
from app.modules.boards.schemas import (
    DEFAULT_BONUS_CAP,
    BoardPositionResponse,
    BoardStatus,
    BonusScoring,
)
from app.modules.boards.shape import BoardShape


class BoardRepository:
    def __init__(self, database: AsyncIOMotorDatabase) -> None:  # type: ignore[type-arg]
        self._collection = database["event_boards"]

    async def get_by_event(self, event_id: str) -> BoardDocument | None:
        object_id = self._object_id(event_id)
        if object_id is None:
            return None
        return cast(BoardDocument | None, await self._collection.find_one({"event_id": object_id}))

    async def save_draft(
        self,
        event_id: str,
        positions: list[BoardPositionResponse],
        expected_revision: int,
        actor_id: str,
        *,
        shape: BoardShape,
        row_bonus: int | None = None,
        column_bonus: int | None = None,
        bonus_slots: int = 0,
        bonus_scoring: BonusScoring = BonusScoring.COMPLETION,
        bonus_cap: int = DEFAULT_BONUS_CAP,
    ) -> BoardDocument | None:
        object_id = self._object_id(event_id)
        if object_id is None:
            return None
        now = datetime.now(UTC)
        # The estimate is computed from the card on every read (060), never stored.
        serialized = [
            position.model_dump(mode="python", exclude={"card": {"estimate"}})
            for position in positions
        ]
        if expected_revision == 0:
            document: BoardDocument = {
                "_id": ObjectId(),
                "event_id": object_id,
                "status": BoardStatus.DRAFT,
                "revision": 1,
                "rows": shape.rows,
                "columns": shape.columns,
                "row_bonus": row_bonus,
                "column_bonus": column_bonus,
                "bonus_slots": bonus_slots,
                "bonus_scoring": bonus_scoring,
                "bonus_cap": bonus_cap,
                "positions": serialized,
                "created_by": actor_id,
                "updated_by": actor_id,
                "created_at": now,
                "updated_at": now,
            }
            try:
                await self._collection.insert_one(document)
            except DuplicateKeyError:
                return None
            return document
        document = await self._collection.find_one_and_update(
            {
                "event_id": object_id,
                "status": BoardStatus.DRAFT,
                "revision": expected_revision,
            },
            {
                "$set": {
                    "rows": shape.rows,
                    "columns": shape.columns,
                    "row_bonus": row_bonus,
                    "column_bonus": column_bonus,
                    "bonus_slots": bonus_slots,
                    "bonus_scoring": bonus_scoring,
                    "bonus_cap": bonus_cap,
                    "positions": serialized,
                    "updated_by": actor_id,
                    "updated_at": now,
                },
                # Square boards before feature 089 stored `size`; rows/columns replace it.
                "$unset": {"size": ""},
                "$inc": {"revision": 1},
            },
            return_document=ReturnDocument.AFTER,
        )
        return cast(BoardDocument | None, document)

    async def replace_positions(
        self,
        event_id: str,
        expected_revision: int,
        positions: list[dict[str, Any]],
        updated_by: str,
    ) -> BoardDocument | None:
        """Live update of several squares at once (feature 067); None if the board changed."""
        object_id = self._object_id(event_id)
        if object_id is None:
            return None
        document = await self._collection.find_one_and_update(
            {"event_id": object_id, "status": BoardStatus.PUBLISHED, "revision": expected_revision},
            {
                "$set": {
                    "positions": positions,
                    "updated_by": updated_by,
                    "updated_at": datetime.now(UTC),
                },
                "$inc": {"revision": 1},
            },
            return_document=ReturnDocument.AFTER,
        )
        return cast(BoardDocument | None, document)

    async def replace_card(
        self,
        event_id: str,
        expected_revision: int,
        position: int,
        snapshot: dict[str, Any],
        record: dict[str, Any],
    ) -> BoardDocument | None:
        """Live fix of one square (feature 036); None if the board changed meanwhile."""
        object_id = self._object_id(event_id)
        if object_id is None:
            return None
        document = await self._collection.find_one_and_update(
            {
                "event_id": object_id,
                "status": BoardStatus.PUBLISHED,
                "revision": expected_revision,
                "positions.position": position,
            },
            {
                "$set": {
                    "positions.$.card": snapshot,
                    "updated_by": record["updated_by"],
                    "updated_at": record["updated_at"],
                },
                "$push": {"positions.$.updates": record},
                "$inc": {"revision": 1},
            },
            return_document=ReturnDocument.AFTER,
        )
        return cast(BoardDocument | None, document)

    async def publish(self, event_id: str, actor_id: str) -> None:
        object_id = self._object_id(event_id)
        if object_id is None:
            return
        await self._collection.update_one(
            {"event_id": object_id, "status": BoardStatus.DRAFT},
            {
                "$set": {
                    "status": BoardStatus.PUBLISHED,
                    "published_by": actor_id,
                    "published_at": datetime.now(UTC),
                }
            },
        )

    @staticmethod
    def _object_id(value: str) -> ObjectId | None:
        try:
            return ObjectId(value)
        except (InvalidId, TypeError):
            return None
