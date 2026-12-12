from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Any, cast

from bson import ObjectId
from bson.errors import InvalidId
from motor.motor_asyncio import AsyncIOMotorDatabase
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from app.modules.submissions.models import SubmissionDocument
from app.modules.submissions.schemas import (
    SubmissionKind,
    SubmissionSource,
    SubmissionStatus,
)

OWN_SUBMISSIONS_LIMIT = 500
HOLD_FIELDS = ("held_at", "held_by", "held_by_name", "hold_note")
# A pending submission is on hold while it has `held_at` (feature 119).
ON_HOLD: dict[str, Any] = {"held_at": {"$exists": True}}
NOT_ON_HOLD: dict[str, Any] = {"held_at": {"$exists": False}}


def preverification_gate(event_id: ObjectId, player_id: ObjectId, position: int) -> str:
    return f"{event_id}:{player_id}:{position}"


class OpenPreverificationExists(Exception):
    """The player already has a pending or accepted pre-verification for that card."""


class SubmissionRepository:
    def __init__(self, database: AsyncIOMotorDatabase) -> None:  # type: ignore[type-arg]
        self._collection = database["submissions"]

    async def insert(self, document: SubmissionDocument) -> bool:
        """False when a pending or accepted pre-verification already exists."""
        try:
            await self._collection.insert_one(document)
        except DuplicateKeyError:
            return False
        return True

    async def get(self, submission_id: str) -> SubmissionDocument | None:
        object_id = self._object_id(submission_id)
        if object_id is None:
            return None
        return cast(SubmissionDocument | None, await self._collection.find_one({"_id": object_id}))

    async def list_for_user(
        self, event_id: ObjectId, user_id: ObjectId
    ) -> list[SubmissionDocument]:
        cursor = (
            self._collection.find({"event_id": event_id, "user_id": user_id})
            .sort("submitted_at", -1)
            .limit(OWN_SUBMISSIONS_LIMIT)
        )
        return cast(list[SubmissionDocument], await cursor.to_list(length=OWN_SUBMISSIONS_LIMIT))

    async def page(
        self,
        event_id: ObjectId,
        status: SubmissionStatus,
        kind: SubmissionKind | None,
        offset: int,
        limit: int,
        newest_first: bool = False,
        extra: dict[str, Any] | None = None,
    ) -> tuple[list[SubmissionDocument], int]:
        query: dict[str, Any] = {"event_id": event_id, "status": status, **(extra or {})}
        if kind is not None:
            query["kind"] = kind
        total = await self._collection.count_documents(query)
        order = -1 if newest_first else 1
        cursor = self._collection.find(query).sort("submitted_at", order).skip(offset).limit(limit)
        return cast(list[SubmissionDocument], await cursor.to_list(length=limit)), total

    async def open_drops(
        self,
        event_id: ObjectId,
        player_ids: set[ObjectId],
        positions: set[int],
        digests: set[str],
    ) -> list[SubmissionDocument]:
        """Pending/accepted drops of these players on these tiles, or with these screenshot
        files: the candidates for possible duplicates (feature 035)."""
        alternatives: list[dict[str, Any]] = []
        if player_ids and positions:
            alternatives.append(
                {"player_id": {"$in": list(player_ids)}, "position": {"$in": list(positions)}}
            )
            # A DropTracker drop still waiting for its tile may be on any of them (110).
            alternatives.append(
                {
                    "player_id": {"$in": list(player_ids)},
                    "tile_options.position": {"$in": list(positions)},
                }
            )
        if digests:
            alternatives.append({"screenshot_sha256": {"$in": list(digests)}})
            alternatives.append({"more_screenshots.sha256": {"$in": list(digests)}})
        if not alternatives:
            return []
        cursor = self._collection.find(
            {
                "event_id": event_id,
                "kind": SubmissionKind.DROP,
                "status": {"$in": [SubmissionStatus.PENDING, SubmissionStatus.ACCEPTED]},
                "$or": alternatives,
            }
        )
        return cast(list[SubmissionDocument], await cursor.to_list(length=None))

    async def by_droptracker_drops(
        self, event_id: ObjectId, drop_ids: set[int]
    ) -> list[SubmissionDocument]:
        """Every submission made from these DropTracker drops, on any tile and in any status: one
        drop counts on every card that accepts it (feature 104)."""
        if not drop_ids:
            return []
        cursor = self._collection.find(
            {
                "event_id": event_id,
                "$or": [
                    {"droptracker_drop_id": {"$in": list(drop_ids)}},
                    {"droptracker_confirms": {"$in": list(drop_ids)}},
                ],
            }
        )
        return cast(list[SubmissionDocument], await cursor.to_list(length=None))

    async def tile_drops(
        self, event_id: ObjectId, team_id: ObjectId, position: int
    ) -> list[SubmissionDocument]:
        """A team's pending and accepted drops on one tile, newest first (feature 035)."""
        cursor = self._collection.find(
            {
                "event_id": event_id,
                "team_id": team_id,
                "position": position,
                "kind": SubmissionKind.DROP,
                "status": {"$in": [SubmissionStatus.PENDING, SubmissionStatus.ACCEPTED]},
            }
        ).sort("submitted_at", -1)
        return cast(list[SubmissionDocument], await cursor.to_list(length=None))

    async def revert(
        self,
        submission_id: ObjectId,
        reviewer_id: str,
        reviewer_name: str,
        reason: str,
        note: str | None,
    ) -> SubmissionDocument | None:
        """Turns an accepted submission into a rejected one, only if it's still accepted."""
        now = datetime.now(UTC)
        return cast(
            SubmissionDocument | None,
            await self._collection.find_one_and_update(
                {"_id": submission_id, "status": SubmissionStatus.ACCEPTED},
                {
                    "$set": {
                        "status": SubmissionStatus.REJECTED,
                        "reviewed_at": now,
                        "reviewed_by": reviewer_id,
                        "reviewer_name": reviewer_name,
                        "rejection_reason": reason,
                        "rejection_note": note,
                        "reverted_at": now,
                        "reverted_by": reviewer_id,
                    },
                    # A reverted pre-verification frees the slot for a new one.
                    "$unset": {"preverification_gate": ""},
                },
                return_document=ReturnDocument.AFTER,
            ),
        )

    async def revert_rejection(
        self,
        submission_id: ObjectId,
        reviewer_id: str,
        reviewer_name: str,
        gate: str | None,
    ) -> SubmissionDocument | None:
        """Turns a rejected submission into an accepted one, only if it's still rejected (097).
        A pre-verification takes its gate back; raises OpenPreverificationExists when another
        one holds it."""
        now = datetime.now(UTC)
        changes: dict[str, Any] = {
            "status": SubmissionStatus.ACCEPTED,
            "reviewed_at": now,
            "reviewed_by": reviewer_id,
            "reviewer_name": reviewer_name,
            "rejection_reason": None,
            "rejection_note": None,
            "reverted_at": now,
            "reverted_by": reviewer_id,
        }
        if gate is not None:
            changes["preverification_gate"] = gate
        try:
            return cast(
                SubmissionDocument | None,
                await self._collection.find_one_and_update(
                    {"_id": submission_id, "status": SubmissionStatus.REJECTED},
                    {"$set": changes},
                    return_document=ReturnDocument.AFTER,
                ),
            )
        except DuplicateKeyError as error:
            raise OpenPreverificationExists from error

    async def hold(
        self, submission_id: ObjectId, reviewer_id: str, reviewer_name: str, note: str | None
    ) -> SubmissionDocument | None:
        """Puts a pending submission on hold (119), only if it's still pending and not held."""
        return cast(
            SubmissionDocument | None,
            await self._collection.find_one_and_update(
                {"_id": submission_id, "status": SubmissionStatus.PENDING, **NOT_ON_HOLD},
                {"$set": self._hold_fields(reviewer_id, reviewer_name, note)},
                return_document=ReturnDocument.AFTER,
            ),
        )

    async def release(self, submission_id: ObjectId) -> SubmissionDocument | None:
        """Takes a held submission back to the pending queue (119)."""
        return cast(
            SubmissionDocument | None,
            await self._collection.find_one_and_update(
                {"_id": submission_id, "status": SubmissionStatus.PENDING, **ON_HOLD},
                {"$unset": dict.fromkeys(HOLD_FIELDS, "")},
                return_document=ReturnDocument.AFTER,
            ),
        )

    async def revert_to_hold(
        self,
        submission_id: ObjectId,
        decided: SubmissionStatus,
        reviewer_id: str,
        reviewer_name: str,
        note: str | None,
        gate: str | None,
    ) -> SubmissionDocument | None:
        """An accepted or rejected submission back to pending, on hold (119), only if it still has
        the `decided` status. A rejected pre-verification takes its gate back; raises
        OpenPreverificationExists when another one holds it."""
        now = datetime.now(UTC)
        changes: dict[str, Any] = {
            "status": SubmissionStatus.PENDING,
            "reviewed_at": None,
            "reviewed_by": None,
            "reviewer_name": None,
            "rejection_reason": None,
            "rejection_note": None,
            "reverted_at": now,
            "reverted_by": reviewer_id,
            **self._hold_fields(reviewer_id, reviewer_name, note, now),
        }
        if gate is not None:
            changes["preverification_gate"] = gate
        try:
            return cast(
                SubmissionDocument | None,
                await self._collection.find_one_and_update(
                    {"_id": submission_id, "status": decided},
                    {"$set": changes},
                    return_document=ReturnDocument.AFTER,
                ),
            )
        except DuplicateKeyError as error:
            raise OpenPreverificationExists from error

    @staticmethod
    def _hold_fields(
        reviewer_id: str, reviewer_name: str, note: str | None, at: datetime | None = None
    ) -> dict[str, Any]:
        return {
            "held_at": at or datetime.now(UTC),
            "held_by": reviewer_id,
            "held_by_name": reviewer_name,
            "hold_note": note,
        }

    async def pending_counts(
        self, event_id: ObjectId, exclude_team: ObjectId | None = None, held: bool | None = None
    ) -> dict[str, int]:
        """Pending submissions per kind; `held` keeps only those on hold or only the rest (119),
        None counts both."""
        match: dict[str, Any] = {"event_id": event_id, "status": SubmissionStatus.PENDING}
        if held is not None:
            match.update(ON_HOLD if held else NOT_ON_HOLD)
        if exclude_team is not None:
            match["team_id"] = {"$ne": exclude_team}
        pipeline: list[dict[str, Any]] = [
            {"$match": match},
            {"$group": {"_id": "$kind", "count": {"$sum": 1}}},
        ]
        return {row["_id"]: row["count"] async for row in self._collection.aggregate(pipeline)}

    async def pending_by_team(self, event_id: ObjectId) -> dict[str, int]:
        """Submissions waiting for review per team id (feature 077)."""
        pipeline: list[dict[str, Any]] = [
            {"$match": {"event_id": event_id, "status": SubmissionStatus.PENDING}},
            {"$group": {"_id": "$team_id", "count": {"$sum": 1}}},
        ]
        return {str(row["_id"]): row["count"] async for row in self._collection.aggregate(pipeline)}

    async def preverifications_sent(
        self, event_id: ObjectId
    ) -> dict[tuple[ObjectId, int], datetime]:
        """When each (player, position) first sent a pre-verification that is pending or accepted:
        their starting point on that card (feature 111)."""
        cursor = self._collection.find(
            {
                "event_id": event_id,
                "kind": SubmissionKind.PREVERIFICATION,
                "status": {"$in": [SubmissionStatus.PENDING, SubmissionStatus.ACCEPTED]},
            },
            {"player_id": 1, "position": 1, "submitted_at": 1},
        )
        first: dict[tuple[ObjectId, int], datetime] = {}
        async for row in cursor:
            key = (row["player_id"], row["position"])
            if key not in first or row["submitted_at"] < first[key]:
                first[key] = row["submitted_at"]
        return first

    async def preverification_statuses(
        self, event_id: ObjectId, keys: set[tuple[ObjectId, int]]
    ) -> dict[tuple[ObjectId, int], str]:
        """Best state per (player, position): accepted > pending > rejected."""
        if not keys:
            return {}
        rank = {
            SubmissionStatus.ACCEPTED: 3,
            SubmissionStatus.PENDING: 2,
            SubmissionStatus.REJECTED: 1,
        }
        cursor = self._collection.find(
            {
                "event_id": event_id,
                "kind": SubmissionKind.PREVERIFICATION,
                "$or": [{"player_id": player, "position": position} for player, position in keys],
            },
            {"player_id": 1, "position": 1, "status": 1},
        )
        best: dict[tuple[ObjectId, int], str] = {}
        async for row in cursor:
            key = (row["player_id"], row["position"])
            current = best.get(key)
            if (
                current is None
                or rank[SubmissionStatus(row["status"])] > rank[SubmissionStatus(current)]
            ):
                best[key] = row["status"]
        return best

    async def review(
        self,
        submission_id: ObjectId,
        decision: SubmissionStatus,
        reviewer_id: str,
        reviewer_name: str,
        reason: str | None = None,
        note: str | None = None,
        tile: Mapping[str, Any] | None = None,
    ) -> SubmissionDocument | None:
        """Applies a decision only if the submission is still pending. `tile`: the fields of the
        tile the reviewer picked for a drop that fit several (feature 110)."""
        update: dict[str, Any] = {
            "$set": {
                **(tile or {}),
                "status": decision,
                "reviewed_at": datetime.now(UTC),
                "reviewed_by": reviewer_id,
                "reviewer_name": reviewer_name,
                "rejection_reason": reason,
                "rejection_note": note,
            }
        }
        # A decided submission is no longer on hold (119).
        unset = dict.fromkeys(HOLD_FIELDS, "")
        if decision == SubmissionStatus.REJECTED:
            unset["preverification_gate"] = ""
        else:
            # The tile is decided: the drop counts there only (110).
            unset["tile_options"] = ""
        update["$unset"] = unset
        return cast(
            SubmissionDocument | None,
            await self._collection.find_one_and_update(
                {"_id": submission_id, "status": SubmissionStatus.PENDING},
                update,
                return_document=ReturnDocument.AFTER,
            ),
        )

    async def attach_screenshot(
        self, submission_id: ObjectId, key: str, content_type: str, sha256: str
    ) -> SubmissionDocument | None:
        """Adds a player's screenshot to a pending DropTracker drop that has none (057).
        None when it was reviewed or got a screenshot in the meantime."""
        return cast(
            SubmissionDocument | None,
            await self._collection.find_one_and_update(
                {
                    "_id": submission_id,
                    "status": SubmissionStatus.PENDING,
                    "source": SubmissionSource.DROPTRACKER,
                    "screenshot_key": "",
                    "screenshot_url": {"$in": [None, ""]},
                },
                {
                    "$set": {
                        "screenshot_key": key,
                        "screenshot_type": content_type,
                        "screenshot_sha256": sha256,
                    }
                },
                return_document=ReturnDocument.AFTER,
            ),
        )

    async def unconfirmed_manual_drops(
        self,
        player_id: ObjectId,
        position: int,
        drop_key: str,
        sent_from: datetime,
        sent_until: datetime,
    ) -> list[SubmissionDocument]:
        """Pending or accepted drops the player sent by hand (or bot) in the window that no
        DropTracker drop confirmed yet (feature 102)."""
        cursor = self._collection.find(
            {
                "player_id": player_id,
                "position": position,
                "drop_key": drop_key,
                "kind": SubmissionKind.DROP,
                "status": {"$in": [SubmissionStatus.PENDING, SubmissionStatus.ACCEPTED]},
                "source": {"$ne": SubmissionSource.DROPTRACKER},
                "droptracker_drop_id": {"$exists": False},
                "droptracker_confirms": {"$exists": False},
                "submitted_at": {"$gte": sent_from, "$lte": sent_until},
            }
        )
        return [document async for document in cursor]

    async def confirm_with_droptracker(
        self, submission_id: ObjectId, drop_id: int, received_at: datetime, image_url: str | None
    ) -> bool:
        """Marks a manual submission as also sent by DropTracker (102). False when another
        drop confirmed it in the meantime. The drop ID goes to its own field: one drop of two
        items confirms two submissions on the same tile (105), which the unique automatic-drop
        index (030) wouldn't allow."""
        result = await self._collection.update_one(
            {
                "_id": submission_id,
                "droptracker_drop_id": {"$exists": False},
                "droptracker_confirms": {"$exists": False},
            },
            {
                "$set": {
                    "droptracker_confirms": drop_id,
                    "droptracker_received_at": received_at,
                    "droptracker_image_url": image_url,
                }
            },
        )
        return bool(result.modified_count)

    async def accepted_drops(self, event_id: ObjectId) -> list[SubmissionDocument]:
        """The verified activity scoring consumes (feature 006)."""
        cursor = self._collection.find(
            {
                "event_id": event_id,
                "kind": SubmissionKind.DROP,
                "status": SubmissionStatus.ACCEPTED,
            },
            {
                "team_id": 1,
                "player_id": 1,
                "position": 1,
                "drop_key": 1,
                "drop_name": 1,
                "progress_weight": 1,
                "quantity": 1,
            },
        ).sort("_id", 1)  # submission order decides which drops fit under a cap (087)
        return cast(list[SubmissionDocument], await cursor.to_list(length=None))

    async def recent_accepted_drops(
        self, event_id: ObjectId, team_id: ObjectId, limit: int
    ) -> list[SubmissionDocument]:
        """A team's newest accepted drops, for its team page (feature 050)."""
        cursor = (
            self._collection.find(
                {
                    "event_id": event_id,
                    "team_id": team_id,
                    "kind": SubmissionKind.DROP,
                    "status": SubmissionStatus.ACCEPTED,
                },
                {
                    "player_id": 1,
                    "position": 1,
                    "card_name": 1,
                    "drop_key": 1,
                    "drop_name": 1,
                    "quantity": 1,
                    "reviewed_at": 1,
                    "submitted_at": 1,
                },
            )
            .sort([("reviewed_at", -1), ("_id", -1)])
            .limit(limit)
        )
        return cast(list[SubmissionDocument], await cursor.to_list(length=None))

    @staticmethod
    def _object_id(value: str) -> ObjectId | None:
        try:
            return ObjectId(value)
        except (InvalidId, TypeError):
            return None
