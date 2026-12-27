import builtins
from typing import Any, cast

from bson import ObjectId
from bson.errors import InvalidId
from motor.motor_asyncio import AsyncIOMotorDatabase
from pymongo import ReturnDocument, UpdateOne

from app.modules.infographics.models import InfographicDocument, InfographicKind, PlayerGpRow


class InfographicRepository:
    def __init__(self, database: AsyncIOMotorDatabase) -> None:  # type: ignore[type-arg]
        self._collection = database["event_infographics"]
        self._player_gp = database["event_player_gp"]

    async def list(self, event_id: ObjectId) -> list[InfographicDocument]:
        cursor = self._collection.find({"event_id": event_id}).sort(
            [("kind", 1), ("position", 1), ("order", 1), ("_id", 1)]
        )
        return cast(list[InfographicDocument], await cursor.to_list(length=None))

    async def player_gp(self, event_id: ObjectId) -> builtins.list[PlayerGpRow]:
        document = await self._player_gp.find_one({"_id": event_id})
        return cast(builtins.list[PlayerGpRow], document["players"]) if document else []

    async def set_player_gp(self, event_id: ObjectId, players: builtins.list[PlayerGpRow]) -> None:
        """Replaces the event's whole list (feature 130)."""
        await self._player_gp.replace_one({"_id": event_id}, {"players": players}, upsert=True)

    async def get(self, event_id: str, infographic_id: str) -> InfographicDocument | None:
        try:
            query = {"_id": ObjectId(infographic_id), "event_id": ObjectId(event_id)}
        except InvalidId:
            return None
        return cast(InfographicDocument | None, await self._collection.find_one(query))

    async def save_tile(
        self, event_id: ObjectId, team_id: ObjectId, position: int, image: dict[str, Any]
    ) -> InfographicDocument:
        """Adds or replaces the team's image on that tile."""
        document = await self._collection.find_one_and_update(
            {
                "event_id": event_id,
                "kind": InfographicKind.TILE,
                "team_id": team_id,
                "position": position,
            },
            {"$set": image, "$setOnInsert": {"title": None, "order": None}},
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        return cast(InfographicDocument, document)

    async def save_fixed(
        self, event_id: ObjectId, slot: str, image: dict[str, Any]
    ) -> InfographicDocument:
        """Adds or replaces the image of that place of the page."""
        document = await self._collection.find_one_and_update(
            {"event_id": event_id, "kind": InfographicKind.FIXED, "slot": slot},
            {
                "$set": image,
                "$setOnInsert": {"team_id": None, "position": None, "title": None, "order": None},
            },
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        return cast(InfographicDocument, document)

    async def save_logo(
        self, event_id: ObjectId, team_id: ObjectId, image: dict[str, Any]
    ) -> InfographicDocument:
        """Adds or replaces the team's logo (feature 132)."""
        document = await self._collection.find_one_and_update(
            {"event_id": event_id, "kind": InfographicKind.LOGO, "team_id": team_id},
            {"$set": image, "$setOnInsert": {"position": None, "title": None, "order": None}},
            upsert=True,
            return_document=ReturnDocument.AFTER,
        )
        return cast(InfographicDocument, document)

    async def insert(self, document: InfographicDocument) -> None:
        await self._collection.insert_one(document)

    async def update(self, infographic_id: ObjectId, changes: dict[str, Any]) -> None:
        await self._collection.update_one({"_id": infographic_id}, {"$set": changes})

    async def reorder(self, infographic_ids: builtins.list[ObjectId]) -> None:
        if infographic_ids:
            await self._collection.bulk_write(
                [
                    UpdateOne({"_id": key}, {"$set": {"order": order}})
                    for order, key in enumerate(infographic_ids)
                ]
            )

    async def delete(self, infographic_id: ObjectId) -> None:
        await self._collection.delete_one({"_id": infographic_id})
