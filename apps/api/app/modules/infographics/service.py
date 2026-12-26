"""Images made by the clan for the end of bingo page (feature 126). They are illustration only:
nothing here changes or checks a score."""

from datetime import UTC, datetime
from typing import Any
from uuid import uuid4

from bson import ObjectId

from app.core.exceptions import AppException, NotFoundError
from app.core.logging import get_logger, log_event
from app.core.storage import ScreenshotStorage
from app.modules.auth.schemas import CurrentUser
from app.modules.boards.repository import BoardRepository
from app.modules.events.models import EventDocument
from app.modules.events.repository import EventRepository
from app.modules.events.schemas import EventStatus
from app.modules.infographics.models import InfographicDocument, InfographicKind
from app.modules.infographics.repository import InfographicRepository
from app.modules.infographics.schemas import (
    MAX_OTHER_IMAGES,
    EventInfographics,
    SavedTileInfographic,
    TileInfographic,
    TitledImage,
)
from app.modules.submissions.images import sniff_image_type
from app.modules.teams.repository import TeamRepository

IMAGE_INVALID = "Infographic must be a PNG, JPEG or WebP image"
IMAGE_TOO_LARGE = "Infographic is too large"
DRAFT_EVENT = "Infographics can be added once the event is active"
TOO_MANY_IMAGES = "Too many images"
ORDER_OUTDATED = "The images changed: reload the page"

logger = get_logger(__name__)


class InfographicService:
    def __init__(
        self,
        infographics: InfographicRepository,
        events: EventRepository,
        teams: TeamRepository,
        boards: BoardRepository,
        storage: ScreenshotStorage,
        max_bytes: int,
    ) -> None:
        self._infographics = infographics
        self._events = events
        self._teams = teams
        self._boards = boards
        self._storage = storage
        self._max_bytes = max_bytes

    async def listing(self, event_id: str) -> EventInfographics:
        """Everything uploaded for the event, for administrators."""
        event = await self._open_event(event_id)
        return _to_listing(await self._infographics.list(event["_id"]))

    async def published(self, event_id: str, team_ids: set[str]) -> EventInfographics:
        """What the end of bingo page shows: the podium teams' tiles and the other images."""
        listing = _to_listing(await self._infographics.list(ObjectId(event_id)))
        listing.tiles = [tile for tile in listing.tiles if tile.team_id in team_ids]
        return listing

    async def save_tile(
        self, event_id: str, team_id: str, position: int, data: bytes, admin: CurrentUser
    ) -> SavedTileInfographic:
        event = await self._open_event(event_id)
        team = await self._teams.get(event_id, team_id)
        if team is None:
            raise NotFoundError("Team")
        card_name = await self._card_name(event_id, position)
        image = await self._store(f"{event['_id']}/{team['_id']}-{position}", data, admin)
        document = await self._infographics.save_tile(event["_id"], team["_id"], position, image)
        return SavedTileInfographic(**_to_tile(document).model_dump(), card_name=card_name)

    async def add_image(
        self, event_id: str, title: str, data: bytes, admin: CurrentUser
    ) -> TitledImage:
        event = await self._open_event(event_id)
        others = await self._others(event["_id"])
        if len(others) >= MAX_OTHER_IMAGES:
            raise AppException(409, TOO_MANY_IMAGES)
        infographic_id = ObjectId()
        image = await self._store(f"{event['_id']}/{infographic_id}", data, admin)
        document: InfographicDocument = {
            "_id": infographic_id,
            "event_id": event["_id"],
            "kind": InfographicKind.OTHER,
            "team_id": None,
            "position": None,
            "title": title,
            "order": max((item["order"] or 0 for item in others), default=-1) + 1,
            "key": image["key"],
            "content_type": image["content_type"],
            "version": image["version"],
            "updated_at": image["updated_at"],
            "updated_by": image["updated_by"],
        }
        await self._infographics.insert(document)
        return _to_image(document)

    async def rename(self, event_id: str, infographic_id: str, title: str) -> TitledImage:
        await self._open_event(event_id)
        document = await self._require(event_id, infographic_id)
        if document["kind"] != InfographicKind.OTHER:
            raise NotFoundError("Image")
        await self._infographics.rename(document["_id"], title)
        return _to_image({**document, "title": title})

    async def reorder(self, event_id: str, infographic_ids: list[str]) -> EventInfographics:
        event = await self._open_event(event_id)
        others = {str(item["_id"]): item["_id"] for item in await self._others(event["_id"])}
        if sorted(infographic_ids) != sorted(others):
            raise AppException(409, ORDER_OUTDATED)
        await self._infographics.reorder([others[key] for key in infographic_ids])
        return await self.listing(event_id)

    async def remove(self, event_id: str, infographic_id: str) -> None:
        await self._open_event(event_id)
        document = await self._require(event_id, infographic_id)
        # Hidden first: nobody gets the image any more even if the file can't be deleted now.
        await self._infographics.delete(document["_id"])
        try:
            await self._storage.delete(document["key"])
        except AppException as error:
            log_event(
                logger, 40, "infographic_delete_failed", id=infographic_id, error=error.detail
            )

    async def owner_team(self, event_id: str, infographic_id: str) -> str | None:
        """The team a tile infographic is about; None for the other images."""
        team_id = (await self._require(event_id, infographic_id))["team_id"]
        return str(team_id) if team_id else None

    async def image(
        self, event_id: str, infographic_id: str, version: str
    ) -> tuple[str | None, bytes | None, str]:
        """A signed URL or the bytes to serve, plus the content type, of that exact upload."""
        document = await self._require(event_id, infographic_id)
        if document["version"] != version:
            raise NotFoundError("Image")
        url = await self._storage.signed_url(document["key"])
        if url is not None:
            return url, None, document["content_type"]
        return None, await self._storage.read(document["key"]), document["content_type"]

    async def _open_event(self, event_id: str) -> EventDocument:
        event = await self._events.get(event_id)
        if event is None:
            raise NotFoundError("Event")
        if event["status"] == EventStatus.DRAFT:
            raise AppException(409, DRAFT_EVENT)
        return event

    async def _card_name(self, event_id: str, position: int) -> str:
        board = await self._boards.get_by_event(event_id)
        for item in (board or {}).get("positions", []):
            if item["position"] == position:
                return str(item["card"]["name"])
        raise NotFoundError("Board position")

    async def _others(self, event_id: ObjectId) -> list[InfographicDocument]:
        return [
            item
            for item in await self._infographics.list(event_id)
            if item["kind"] == InfographicKind.OTHER
        ]

    async def _require(self, event_id: str, infographic_id: str) -> InfographicDocument:
        document = await self._infographics.get(event_id, infographic_id)
        if document is None:
            raise NotFoundError("Image")
        return document

    async def _store(self, name: str, data: bytes, admin: CurrentUser) -> dict[str, Any]:
        """Checks the image from its content, stores it and returns its fields."""
        if len(data) > self._max_bytes:
            raise AppException(413, IMAGE_TOO_LARGE)
        content_type = sniff_image_type(data)
        if content_type is None:
            raise AppException(422, IMAGE_INVALID)
        key = f"infographics/{name}"
        await self._storage.put(key, data, content_type)
        return {
            "key": key,
            "content_type": content_type,
            "version": uuid4().hex,
            "updated_at": datetime.now(UTC),
            "updated_by": admin.id,
        }


def _to_listing(documents: list[InfographicDocument]) -> EventInfographics:
    return EventInfographics(
        tiles=[_to_tile(item) for item in documents if item["kind"] == InfographicKind.TILE],
        images=[_to_image(item) for item in documents if item["kind"] == InfographicKind.OTHER],
    )


def _to_tile(document: InfographicDocument) -> TileInfographic:
    return TileInfographic(
        id=str(document["_id"]),
        team_id=str(document["team_id"]),
        position=document["position"] or 0,
        version=document["version"],
    )


def _to_image(document: InfographicDocument) -> TitledImage:
    return TitledImage(
        id=str(document["_id"]), title=document["title"] or "", version=document["version"]
    )
