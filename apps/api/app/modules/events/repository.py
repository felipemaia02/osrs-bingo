from builtins import list as builtin_list
from datetime import UTC, datetime
from typing import Any, cast

from bson import ObjectId
from bson.errors import InvalidId
from motor.motor_asyncio import AsyncIOMotorDatabase
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.core.logging import get_logger, log_event
from app.modules.events.models import EventDocument
from app.modules.events.schemas import EventCreate, EventRules, EventStatus, EventUpdate

EVENTS_COLLECTION = "events"


class EventRepository:
    _logger = get_logger(__name__)

    def __init__(self, database: AsyncIOMotorDatabase) -> None:  # type: ignore[type-arg]
        self._collection = database[EVENTS_COLLECTION]

    async def create(self, payload: EventCreate) -> EventDocument:
        now = datetime.now(UTC)
        document: EventDocument = {
            "_id": ObjectId(),
            "name": payload.name,
            "description": payload.description,
            "buy_in": payload.buy_in,
            "start_at": payload.start_at,
            "end_at": payload.end_at,
            "status": EventStatus.DRAFT,
            "created_at": now,
            "updated_at": now,
        }
        await self._collection.insert_one(document)
        log_event(self._logger, 20, "event_document_inserted", event_id=str(document["_id"]))
        return document

    async def has_draft(self) -> bool:
        """Whether a draft event exists (one draft at a time, feature 068 revision 1)."""
        return bool(await self._collection.count_documents({"status": EventStatus.DRAFT}, limit=1))

    async def get(self, event_id: str) -> EventDocument | None:
        object_id = self._object_id(event_id)
        if object_id is None:
            log_event(
                self._logger, 30, "event_lookup_rejected", event_id=event_id, reason="invalid_id"
            )
            return None
        document = await self._collection.find_one({"_id": object_id})
        log_event(self._logger, 20, "event_document_read", event_id=event_id, found=bool(document))
        return document

    async def list_by_ids(self, event_ids: builtin_list[ObjectId]) -> builtin_list[EventDocument]:
        cursor = self._collection.find({"_id": {"$in": event_ids}}).sort("created_at", -1)
        return [document async for document in cursor]

    async def list(
        self, status: EventStatus | builtin_list[EventStatus] | None = None
    ) -> builtin_list[EventDocument]:
        """One status, several (feature 068) or all events when None/empty."""
        statuses = [status] if isinstance(status, EventStatus) else status or []
        query: dict[str, object] = {"status": {"$in": statuses}} if statuses else {}
        cursor = self._collection.find(query).sort("created_at", -1)
        documents = [document async for document in cursor]
        log_event(
            self._logger,
            20,
            "event_documents_listed",
            status=",".join(statuses) if statuses else "all",
            count=len(documents),
        )
        return documents

    async def started_and_ending_after(
        self, now: datetime, ending_after: datetime
    ) -> builtin_list[EventDocument]:
        """Active or finished events already started whose planned end is no earlier than
        `ending_after`, latest start first (feature 135)."""
        cursor = self._collection.find(
            {
                "status": {"$in": [EventStatus.ACTIVE, EventStatus.FINISHED]},
                "start_at": {"$lte": now},
                "end_at": {"$gte": ending_after},
            }
        ).sort("start_at", -1)
        return [document async for document in cursor]

    async def update_draft(self, event_id: str, payload: EventUpdate) -> EventDocument | None:
        object_id = self._object_id(event_id)
        if object_id is None:
            log_event(
                self._logger, 30, "event_update_rejected", event_id=event_id, reason="invalid_id"
            )
            return None
        changes = {**payload.model_dump(), "updated_at": datetime.now(UTC)}
        document = await self._collection.find_one_and_update(
            {"_id": object_id, "status": EventStatus.DRAFT},
            {"$set": changes},
            return_document=ReturnDocument.AFTER,
        )
        log_event(
            self._logger,
            20 if document else 30,
            "event_draft_updated",
            event_id=event_id,
            updated=bool(document),
        )
        return cast(EventDocument | None, document)

    async def set_registration_open(self, event_id: str, open_: bool) -> EventDocument | None:
        object_id = self._object_id(event_id)
        if object_id is None:
            return None
        document = await self._collection.find_one_and_update(
            {"_id": object_id, "status": {"$ne": EventStatus.FINISHED}},
            {"$set": {"registration_open": open_, "updated_at": datetime.now(UTC)}},
            return_document=ReturnDocument.AFTER,
        )
        return cast(EventDocument | None, document)

    async def add_rules_addendum(
        self, event_id: str, addendum: dict[str, Any]
    ) -> EventDocument | None:
        object_id = self._object_id(event_id)
        if object_id is None:
            return None
        document = await self._collection.find_one_and_update(
            {"_id": object_id, "status": EventStatus.ACTIVE},
            {"$push": {"rules_addenda": addendum}, "$set": {"updated_at": datetime.now(UTC)}},
            return_document=ReturnDocument.AFTER,
        )
        return cast(EventDocument | None, document)

    async def update_rules(self, event_id: str, rules: EventRules) -> EventDocument | None:
        object_id = self._object_id(event_id)
        if object_id is None:
            return None
        document = await self._collection.find_one_and_update(
            {"_id": object_id, "status": EventStatus.DRAFT},
            {"$set": {**rules.model_dump(), "updated_at": datetime.now(UTC)}},
            return_document=ReturnDocument.AFTER,
        )
        return cast(EventDocument | None, document)

    async def activate(self, event_id: str) -> tuple[EventDocument | None, bool]:
        object_id = self._object_id(event_id)
        if object_id is None:
            log_event(
                self._logger,
                30,
                "event_activation_rejected",
                event_id=event_id,
                reason="invalid_id",
            )
            return None, False
        try:
            document = await self._collection.find_one_and_update(
                {"_id": object_id, "status": EventStatus.DRAFT},
                {
                    "$set": {"status": EventStatus.ACTIVE, "updated_at": datetime.now(UTC)},
                    # Activation restarts the registrations default: closed (feature 085).
                    "$unset": {"registration_open": ""},
                },
                return_document=ReturnDocument.AFTER,
            )
        except DuplicateKeyError:
            return None, True
        return cast(EventDocument | None, document), False

    async def finish(self, event_id: str) -> EventDocument | None:
        object_id = self._object_id(event_id)
        if object_id is None:
            log_event(
                self._logger, 30, "event_finish_rejected", event_id=event_id, reason="invalid_id"
            )
            return None
        now = datetime.now(UTC)
        document = await self._collection.find_one_and_update(
            {"_id": object_id, "status": EventStatus.ACTIVE},
            {
                "$set": {
                    "status": EventStatus.FINISHED,
                    "updated_at": now,
                    # When the podium window starts (feature 071).
                    "finished_at": now,
                },
                "$unset": {"active_slot": ""},
            },
            return_document=ReturnDocument.AFTER,
        )
        log_event(
            self._logger,
            20 if document else 30,
            "event_finished_in_database",
            event_id=event_id,
            updated=bool(document),
        )
        return cast(EventDocument | None, document)

    @staticmethod
    def _object_id(event_id: str) -> ObjectId | None:
        try:
            return ObjectId(event_id)
        except (InvalidId, TypeError):
            return None
