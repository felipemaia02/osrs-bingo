"""Images made by the clan for the end of bingo page (features 126, 127). They are illustration
only: nothing here changes or checks a score."""

from datetime import UTC, datetime
from typing import Any, cast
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
from app.modules.infographics.models import (
    FixedSlot,
    InfographicDocument,
    InfographicKind,
    PlayerGpRow,
    StoredImage,
)
from app.modules.infographics.repository import InfographicRepository
from app.modules.infographics.schemas import (
    MAX_OTHER_IMAGES,
    EventInfographics,
    FixedImage,
    PlayerGp,
    PlayerGpEntry,
    PlayerGpItem,
    SavedTeamLogo,
    SavedTileInfographic,
    TeamGp,
    TeamLogo,
    TileInfographic,
    TitledImage,
)
from app.modules.items.models import ItemDocument, icon_url
from app.modules.items.names import normalize_name
from app.modules.items.repository import ItemRepository
from app.modules.players.repository import PlayerRepository
from app.modules.profiles.models import ProfileDocument
from app.modules.profiles.repository import ProfileRepository
from app.modules.profiles.showcase import character_version, shown_tier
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
        players: PlayerRepository,
        profiles: ProfileRepository,
        items: ItemRepository,
    ) -> None:
        self._infographics = infographics
        self._events = events
        self._teams = teams
        self._boards = boards
        self._storage = storage
        self._max_bytes = max_bytes
        self._players = players
        self._profiles = profiles
        self._items = items

    async def listing(self, event_id: str) -> EventInfographics:
        """Everything uploaded for the event, for administrators."""
        event = await self._open_event(event_id)
        listing = _to_listing(await self._infographics.list(event["_id"]))
        listing.gp_made = await self._gp_made(event_id)
        listing.gp_players = await self._gp_players(event_id)
        return listing

    async def published(self, event_id: str, team_ids: set[str]) -> EventInfographics:
        """What the end of bingo page shows: every image and every player's GP, but only the
        podium teams' tiles, logos and totals."""
        listing = _to_listing(await self._infographics.list(ObjectId(event_id)))
        listing.tiles = [tile for tile in listing.tiles if tile.team_id in team_ids]
        listing.logos = [logo for logo in listing.logos if logo.team_id in team_ids]
        listing.gp_made = [row for row in await self._gp_made(event_id) if row.team_id in team_ids]
        listing.gp_players = await self._gp_players(event_id)
        return listing

    async def set_gp_made(self, event_id: str, amounts: dict[str, int | None]) -> EventInfographics:
        await self._open_event(event_id)
        teams = {str(team["_id"]): team["_id"] for team in await self._teams.list(event_id)}
        if not amounts.keys() <= teams.keys():
            raise NotFoundError("Team")
        await self._teams.set_gp_made({teams[key]: amount for key, amount in amounts.items()})
        return await self.listing(event_id)

    async def set_gp_players(
        self, event_id: str, players: list[PlayerGpEntry]
    ) -> EventInfographics:
        """Replaces the list of what each player made (feature 130)."""
        event = await self._open_event(event_id)
        teams = {str(team["_id"]): team["_id"] for team in await self._teams.list(event_id)}
        if not {player.team_id for player in players if player.team_id} <= teams.keys():
            raise NotFoundError("Team")
        # A name can still match someone who left their team: they stay without a character.
        assigned = {
            str(player["_id"]): player["_id"]
            for player in await self._players.list_assigned(event_id)
        }
        icons = await self._item_icons({item.name for player in players for item in player.items})
        rows: list[PlayerGpRow] = [
            {
                "name": player.name,
                "team_id": teams[player.team_id] if player.team_id else None,
                "amount": player.amount,
                "player_id": assigned.get(player.player_id) if player.player_id else None,
                "items": [
                    {
                        "name": item.name,
                        "quantity": item.quantity,
                        "amount": item.amount,
                        "icon_url": icons[item.name],
                    }
                    for item in player.items
                ],
            }
            for player in players
        ]
        await self._infographics.set_player_gp(event["_id"], rows)
        return await self.listing(event_id)

    async def _item_icons(self, names: set[str]) -> dict[str, str | None]:
        """Each item's picture from the site's item list (feature 131)."""
        found: dict[str, list[ItemDocument]] = {}
        for row in await self._items.named([normalize_name(name) for name in names]):
            found.setdefault(row["normalized_name"], []).append(cast(ItemDocument, row))
        return {name: _plain_icon(found.get(normalize_name(name), [])) for name in names}

    async def _profiles_of(self, event_id: str) -> dict[ObjectId, ProfileDocument]:
        """Player id -> their profile, for the event's players with an account on the site."""
        users = {
            player["_id"]: player["user_id"]
            for player in await self._players.list_assigned(event_id)
            if "user_id" in player
        }
        profiles = await self._profiles.showcase(list(users.values()))
        return {key: profiles[user] for key, user in users.items() if user in profiles}

    async def _gp_players(self, event_id: str) -> list[PlayerGp]:
        rows = await self._infographics.player_gp(ObjectId(event_id))
        if not rows:
            return []
        teams = {team["_id"]: team for team in await self._teams.list(event_id)}
        profiles = await self._profiles_of(event_id)
        players = []
        for row in rows:
            player_id = row.get("player_id")
            profile = profiles.get(player_id) if player_id else None
            team = teams.get(row["team_id"]) if row["team_id"] else None
            players.append(
                PlayerGp(
                    name=row["name"],
                    team_name=team["name"] if team else None,
                    team_color=team["color"] if team else None,
                    amount=row["amount"],
                    player_id=str(player_id) if player_id else None,
                    character_version=character_version(profile),
                    tier=shown_tier(profile),
                    items=sorted(
                        (PlayerGpItem(**item) for item in row.get("items", [])),
                        key=lambda item: -item.amount,
                    ),
                )
            )
        return sorted(players, key=lambda player: (-player.amount, player.name.casefold()))

    async def _gp_made(self, event_id: str) -> list[TeamGp]:
        rows = [
            TeamGp(team_id=str(team["_id"]), amount=team["gp_made"])
            for team in await self._teams.list(event_id)
            if "gp_made" in team
        ]
        return sorted(rows, key=lambda row: -row.amount)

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

    async def save_fixed(
        self, event_id: str, slot: FixedSlot, data: bytes, admin: CurrentUser
    ) -> FixedImage:
        event = await self._open_event(event_id)
        image = await self._store(f"{event['_id']}/{slot}", data, admin)
        return _to_fixed(await self._infographics.save_fixed(event["_id"], slot, image))

    async def save_logo(
        self, event_id: str, team_id: str, data: bytes, admin: CurrentUser
    ) -> SavedTeamLogo:
        """Adds or replaces a team's logo (feature 132)."""
        event = await self._open_event(event_id)
        team = await self._teams.get(event_id, team_id)
        if team is None:
            raise NotFoundError("Team")
        image = await self._store(f"{event['_id']}/{team['_id']}-logo", data, admin)
        document = await self._infographics.save_logo(event["_id"], team["_id"], image)
        return SavedTeamLogo(**_to_logo(document).model_dump(), team_name=team["name"])

    async def add_stat(
        self, event_id: str, title: str, data: bytes, card: bytes, admin: CurrentUser
    ) -> TitledImage:
        event = await self._open_event(event_id)
        others = await self._others(event["_id"])
        if len(others) >= MAX_OTHER_IMAGES:
            raise AppException(409, TOO_MANY_IMAGES)
        infographic_id = ObjectId()
        images = await self._stat_images(event["_id"], infographic_id, data, card, admin)
        document = cast(
            InfographicDocument,
            {
                "_id": infographic_id,
                "event_id": event["_id"],
                "kind": InfographicKind.OTHER,
                "team_id": None,
                "position": None,
                "title": title,
                "order": max((item["order"] or 0 for item in others), default=-1) + 1,
                **images,
            },
        )
        await self._infographics.insert(document)
        return _to_image(document)

    async def update_stat(
        self,
        event_id: str,
        infographic_id: str,
        title: str,
        data: bytes | None,
        card: bytes | None,
        admin: CurrentUser,
    ) -> TitledImage:
        """Changes the title and whichever of the two images is given."""
        event = await self._open_event(event_id)
        document = await self._require(event_id, infographic_id)
        if document["kind"] != InfographicKind.OTHER:
            raise NotFoundError("Image")
        images = await self._stat_images(event["_id"], document["_id"], data, card, admin)
        changes = {"title": title, **images}
        await self._infographics.update(document["_id"], changes)
        return _to_image(cast(InfographicDocument, {**document, **changes}))

    async def _stat_images(
        self,
        event_id: ObjectId,
        infographic_id: ObjectId,
        data: bytes | None,
        card: bytes | None,
        admin: CurrentUser,
    ) -> dict[str, Any]:
        """Stores the given images and returns their fields. Both are checked before either is
        stored, so a bad one never leaves the other half replaced."""
        for image in (data, card):
            if image is not None:
                self._content_type(image)
        fields: dict[str, Any] = {}
        if data is not None:
            fields |= await self._store(f"{event_id}/{infographic_id}", data, admin)
        if card is not None:
            stored = await self._store(f"{event_id}/{infographic_id}-card", card, admin)
            fields["card"] = {key: stored[key] for key in ("key", "content_type", "version")}
        return fields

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
        for image in _stored_images(document):
            try:
                await self._storage.delete(image["key"])
            except AppException as error:
                log_event(
                    logger, 40, "infographic_delete_failed", id=infographic_id, error=error.detail
                )

    async def owner_team(self, event_id: str, infographic_id: str) -> str | None:
        """The team a tile infographic or a logo is about; None for the other images."""
        team_id = (await self._require(event_id, infographic_id))["team_id"]
        return str(team_id) if team_id else None

    async def image(
        self, event_id: str, infographic_id: str, version: str
    ) -> tuple[str | None, bytes | None, str]:
        """A signed URL or the bytes to serve, plus the content type, of that exact upload."""
        document = await self._require(event_id, infographic_id)
        image = next((row for row in _stored_images(document) if row["version"] == version), None)
        if image is None:
            raise NotFoundError("Image")
        url = await self._storage.signed_url(image["key"])
        if url is not None:
            return url, None, image["content_type"]
        return None, await self._storage.read(image["key"]), image["content_type"]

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
        content_type = self._content_type(data)
        key = f"infographics/{name}"
        await self._storage.put(key, data, content_type)
        return {
            "key": key,
            "content_type": content_type,
            "version": uuid4().hex,
            "updated_at": datetime.now(UTC),
            "updated_by": admin.id,
        }

    def _content_type(self, data: bytes) -> str:
        if len(data) > self._max_bytes:
            raise AppException(413, IMAGE_TOO_LARGE)
        content_type = sniff_image_type(data)
        if content_type is None:
            raise AppException(422, IMAGE_INVALID)
        return content_type


def _plain_icon(versions: list[ItemDocument]) -> str | None:
    """The picture named just like the item, before those of its versions ("… (rotten).png")."""
    images = [item["image"] for item in versions if item["image"]]
    plain = [item["image"] for item in versions if item["image"] == f"{item['name']}.png"]
    return icon_url(next(iter(plain or images), None))


def _stored_images(document: InfographicDocument) -> list[StoredImage]:
    """Its files: the image and, on a stat, its card."""
    image: StoredImage = {
        "key": document["key"],
        "content_type": document["content_type"],
        "version": document["version"],
    }
    return [image, document["card"]] if "card" in document else [image]


def _to_listing(documents: list[InfographicDocument]) -> EventInfographics:
    return EventInfographics(
        tiles=[_to_tile(item) for item in documents if item["kind"] == InfographicKind.TILE],
        # GP made had an image before its table (130): the ones already sent are left out.
        fixed=[
            _to_fixed(item)
            for item in documents
            if item["kind"] == InfographicKind.FIXED and item["slot"] in set(FixedSlot)
        ],
        images=[_to_image(item) for item in documents if item["kind"] == InfographicKind.OTHER],
        logos=[_to_logo(item) for item in documents if item["kind"] == InfographicKind.LOGO],
    )


def _to_tile(document: InfographicDocument) -> TileInfographic:
    return TileInfographic(
        id=str(document["_id"]),
        team_id=str(document["team_id"]),
        position=document["position"] or 0,
        version=document["version"],
    )


def _to_logo(document: InfographicDocument) -> TeamLogo:
    return TeamLogo(
        id=str(document["_id"]), team_id=str(document["team_id"]), version=document["version"]
    )


def _to_fixed(document: InfographicDocument) -> FixedImage:
    return FixedImage(
        id=str(document["_id"]), slot=FixedSlot(document["slot"]), version=document["version"]
    )


def _to_image(document: InfographicDocument) -> TitledImage:
    return TitledImage(
        id=str(document["_id"]),
        title=document["title"] or "",
        version=document["version"],
        card_version=document["card"]["version"] if "card" in document else None,
    )
