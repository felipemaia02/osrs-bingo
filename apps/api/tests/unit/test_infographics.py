"""Images uploaded for the end of bingo page (feature 126)."""

from pathlib import Path
from typing import Any, cast
from unittest.mock import AsyncMock

import pytest
from bson import ObjectId

from app.core.exceptions import AppException, NotFoundError
from app.core.storage import LocalScreenshotStorage
from app.modules.auth.schemas import CurrentUser
from app.modules.infographics.models import FixedSlot
from app.modules.infographics.repository import InfographicRepository
from app.modules.infographics.schemas import (
    MAX_OTHER_IMAGES,
    PlayerGpEntry,
    PlayerGpItemEntry,
)
from app.modules.infographics.service import InfographicService
from app.modules.submissions.images import JPEG_SIGNATURE, PNG_SIGNATURE

EVENT_ID, MACK, MINES = ObjectId(), ObjectId(), ObjectId()
EVENT = str(EVENT_ID)
OZZY, OZZY_USER = ObjectId(), ObjectId()
PNG = PNG_SIGNATURE + b"\x00" * 64
JPEG = JPEG_SIGNATURE + b"\x00" * 64
MAX_BYTES = 1024
ADMIN = CurrentUser(id=str(ObjectId()), discord_id="1", username="Admin", is_admin=True)

ITEMS = [
    {"name": name, "normalized_name": name.casefold(), "image": image}
    for name, image in (
        ("Scythe of Vitur", "Scythe of Vitur (rotten).png"),
        ("Scythe of Vitur", "Scythe of Vitur.png"),
        ("Seers ring", "Seers ring.png"),
    )
]


class FakeInfographics:
    """The collection in memory."""

    def __init__(self) -> None:
        self.items: dict[ObjectId, dict[str, Any]] = {}
        self.players: list[Any] = []

    async def player_gp(self, event_id: ObjectId) -> Any:
        return self.players

    async def set_player_gp(self, event_id: ObjectId, players: Any) -> None:
        self.players = players

    async def list(self, event_id: ObjectId) -> Any:
        found = [item for item in self.items.values() if item["event_id"] == event_id]
        return sorted(found, key=lambda item: (item["position"] or 0, item["order"] or 0))

    async def get(self, event_id: str, infographic_id: str) -> Any:
        item = self.items.get(ObjectId(infographic_id))
        return item if item and str(item["event_id"]) == event_id else None

    async def save_tile(
        self, event_id: ObjectId, team_id: ObjectId, position: int, image: dict[str, Any]
    ) -> Any:
        place = {"event_id": event_id, "kind": "tile", "team_id": team_id, "position": position}
        for item in self.items.values():
            if place.items() <= item.items():
                item.update(image)
                return item
        document = {"_id": ObjectId(), **place, "title": None, "order": None, **image}
        self.items[document["_id"]] = document
        return document

    async def insert(self, document: Any) -> None:
        self.items[document["_id"]] = document

    async def save_fixed(self, event_id: ObjectId, slot: str, image: dict[str, Any]) -> Any:
        place = {"event_id": event_id, "kind": "fixed", "slot": slot}
        for item in self.items.values():
            if place.items() <= item.items():
                item.update(image)
                return item
        document = {"_id": ObjectId(), **place, "team_id": None, "position": None, "order": None}
        document |= image
        self.items[document["_id"]] = document
        return document

    async def save_logo(self, event_id: ObjectId, team_id: ObjectId, image: dict[str, Any]) -> Any:
        place = {"event_id": event_id, "kind": "logo", "team_id": team_id}
        for item in self.items.values():
            if place.items() <= item.items():
                item.update(image)
                return item
        document = {"_id": ObjectId(), **place, "position": None, "order": None, **image}
        self.items[document["_id"]] = document
        return document

    async def update(self, infographic_id: ObjectId, changes: dict[str, Any]) -> None:
        self.items[infographic_id].update(changes)

    async def reorder(self, infographic_ids: Any) -> None:
        for order, key in enumerate(infographic_ids):
            self.items[key]["order"] = order

    async def delete(self, infographic_id: ObjectId) -> None:
        del self.items[infographic_id]


@pytest.fixture
def events() -> AsyncMock:
    mock = AsyncMock()
    mock.get.return_value = {"_id": EVENT_ID, "status": "finished"}
    return mock


@pytest.fixture
def service(events: AsyncMock, tmp_path: Path) -> InfographicService:
    teams, boards = AsyncMock(), AsyncMock()
    known: dict[str, dict[str, Any]] = {
        str(key): {"_id": key, "name": name, "color": None}
        for key, name in ((MACK, "Mack"), (MINES, "Mines"))
    }

    async def set_gp_made(amounts: dict[ObjectId, int | None]) -> None:
        for key, amount in amounts.items():
            known[str(key)].pop("gp_made", None)
            if amount is not None:
                known[str(key)]["gp_made"] = amount

    teams.set_gp_made.side_effect = set_gp_made
    teams.list.side_effect = lambda event_id: list(known.values())
    teams.get.side_effect = lambda event_id, team_id: known.get(team_id)
    boards.get_by_event.return_value = {
        "positions": [{"position": n, "card": {"name": f"Tile {n}"}} for n in (1, 2)]
    }
    players, profiles, items = AsyncMock(), AsyncMock(), AsyncMock()
    players.list_assigned.return_value = [{"_id": OZZY, "user_id": OZZY_USER}]
    profiles.showcase.return_value = {
        OZZY_USER: {
            "character": {"version": "c1"},
            "accounts": [],
            "tier_override": {"tier": "late"},
        }
    }
    items.named.side_effect = lambda names: [
        row for row in ITEMS if row["normalized_name"] in names
    ]
    return InfographicService(
        cast(InfographicRepository, FakeInfographics()),
        events,
        teams,
        boards,
        LocalScreenshotStorage(tmp_path),
        MAX_BYTES,
        players,
        profiles,
        items,
    )


async def test_sending_the_same_tile_again_replaces_its_image(
    service: InfographicService, tmp_path: Path
) -> None:
    first = await service.save_tile(EVENT, str(MACK), 1, PNG, ADMIN)
    second = await service.save_tile(EVENT, str(MACK), 1, JPEG, ADMIN)

    assert first.id == second.id and first.version != second.version
    assert second.card_name == "Tile 1"
    assert len((await service.listing(EVENT)).tiles) == 1
    assert len([path for path in tmp_path.rglob("*") if path.is_file()]) == 1
    assert await service.image(EVENT, second.id, second.version) == (None, JPEG, "image/jpeg")
    with pytest.raises(NotFoundError):
        await service.image(EVENT, first.id, first.version)


@pytest.mark.parametrize(
    ("team", "position", "data", "status_code"),
    [
        (str(ObjectId()), 1, PNG, 404),
        (str(MACK), 3, PNG, 404),
        (str(MACK), 1, b"GIF89a", 422),
        (str(MACK), 1, PNG + b"\x00" * MAX_BYTES, 413),
    ],
)
async def test_a_file_that_does_not_fit_is_refused(
    service: InfographicService, team: str, position: int, data: bytes, status_code: int
) -> None:
    with pytest.raises(AppException) as error:
        await service.save_tile(EVENT, team, position, data, ADMIN)

    assert error.value.status_code == status_code
    assert not (await service.listing(EVENT)).tiles


async def test_drafts_take_no_images_and_active_events_do(
    service: InfographicService, events: AsyncMock
) -> None:
    events.get.return_value = {"_id": EVENT_ID, "status": "draft"}
    with pytest.raises(AppException) as error:
        await service.save_tile(EVENT, str(MACK), 1, PNG, ADMIN)
    assert error.value.status_code == 409

    events.get.return_value = {"_id": EVENT_ID, "status": "active"}
    assert (await service.save_tile(EVENT, str(MACK), 1, PNG, ADMIN)).position == 1


async def test_only_the_podium_teams_tiles_are_published(service: InfographicService) -> None:
    await service.save_tile(EVENT, str(MACK), 1, PNG, ADMIN)
    await service.save_tile(EVENT, str(MINES), 1, PNG, ADMIN)
    await service.add_stat(EVENT, "Top scorers", PNG, PNG, ADMIN)

    published = await service.published(EVENT, {str(MACK)})

    assert [tile.team_id for tile in published.tiles] == [str(MACK)]
    assert [image.title for image in published.images] == ["Top scorers"]


async def test_each_fixed_place_keeps_one_image(service: InfographicService) -> None:
    first = await service.save_fixed(EVENT, FixedSlot.HONOURABLE, PNG, ADMIN)
    second = await service.save_fixed(EVENT, FixedSlot.HONOURABLE, JPEG, ADMIN)
    await service.save_fixed(EVENT, FixedSlot.DRIEST_TEAM, PNG, ADMIN)

    assert first.id == second.id and first.version != second.version
    published = await service.published(EVENT, set())
    assert {image.slot for image in published.fixed} == {"honourable", "driest_team"}
    assert not published.images and await service.owner_team(EVENT, second.id) is None
    await service.remove(EVENT, second.id)
    assert [image.slot for image in (await service.listing(EVENT)).fixed] == ["driest_team"]


async def test_a_gp_image_sent_before_the_table_is_left_out(service: InfographicService) -> None:
    await service.save_fixed(EVENT, FixedSlot.HONOURABLE, PNG, ADMIN)
    fake = cast(FakeInfographics, service._infographics)
    next(iter(fake.items.values()))["slot"] = "gp"
    assert (await service.listing(EVENT)).fixed == []


async def test_the_gp_of_each_team_is_typed_changed_and_removed(
    service: InfographicService,
) -> None:
    await service.set_gp_made(EVENT, {str(MACK): 3_020_000_000, str(MINES): 3_480_000_000})
    rows = [(row.team_id, row.amount) for row in (await service.listing(EVENT)).gp_made]
    assert rows == [(str(MINES), 3_480_000_000), (str(MACK), 3_020_000_000)]
    assert [row.team_id for row in (await service.published(EVENT, {str(MACK)})).gp_made] == [
        str(MACK)
    ]

    with pytest.raises(NotFoundError):
        await service.set_gp_made(EVENT, {str(MACK): 1, str(ObjectId()): 1})
    listing = await service.set_gp_made(EVENT, {str(MINES): None})
    assert [(row.team_id, row.amount) for row in listing.gp_made] == [(str(MACK), 3_020_000_000)]


async def test_titled_images_are_renamed_ordered_and_removed(
    service: InfographicService, tmp_path: Path
) -> None:
    tile = await service.save_tile(EVENT, str(MACK), 1, PNG, ADMIN)
    gp = await service.add_stat(EVENT, "GP", PNG, PNG, ADMIN)
    top = await service.add_stat(EVENT, "Top", PNG, PNG, ADMIN)
    renamed = await service.update_stat(EVENT, gp.id, "GP earned", None, None, ADMIN)
    assert renamed.version == gp.version
    replaced = await service.update_stat(EVENT, gp.id, "GP earned", JPEG, None, ADMIN)
    assert replaced.version != gp.version
    assert (await service.image(EVENT, gp.id, replaced.version))[1] == JPEG

    listing = await service.reorder(EVENT, [top.id, gp.id])
    assert [image.title for image in listing.images] == ["Top", "GP earned"]
    for outdated in ([top.id], [top.id, gp.id, tile.id]):
        with pytest.raises(AppException) as error:
            await service.reorder(EVENT, outdated)
        assert error.value.status_code == 409
    with pytest.raises(NotFoundError):
        await service.update_stat(EVENT, tile.id, "Not a stat", None, None, ADMIN)

    await service.remove(EVENT, top.id)
    assert [image.title for image in (await service.listing(EVENT)).images] == ["GP earned"]
    assert not list(tmp_path.rglob(f"{top.id}*"))


async def test_a_stat_has_its_own_card_image(service: InfographicService) -> None:
    stat = await service.add_stat(EVENT, "Most EHB", PNG, JPEG, ADMIN)
    assert stat.card_version and stat.card_version != stat.version
    assert (await service.image(EVENT, stat.id, stat.version))[1] == PNG
    assert await service.image(EVENT, stat.id, stat.card_version) == (None, JPEG, "image/jpeg")

    changed = await service.update_stat(EVENT, stat.id, "Most EHB", None, PNG, ADMIN)
    assert changed.version == stat.version and changed.card_version != stat.card_version
    with pytest.raises(NotFoundError):
        await service.image(EVENT, stat.id, stat.card_version)

    with pytest.raises(AppException):
        await service.update_stat(EVENT, stat.id, "Most EHB", JPEG, b"GIF89a", ADMIN)
    assert (await service.image(EVENT, stat.id, stat.version))[1] == PNG


async def test_the_number_of_titled_images_is_limited(service: InfographicService) -> None:
    for number in range(MAX_OTHER_IMAGES):
        await service.add_stat(EVENT, f"Image {number}", PNG, PNG, ADMIN)
    with pytest.raises(AppException) as error:
        await service.add_stat(EVENT, "One more", PNG, PNG, ADMIN)
    assert error.value.status_code == 409


async def test_the_gp_of_every_player_is_public_whatever_their_team(
    service: InfographicService,
) -> None:
    players = [
        PlayerGpEntry(name="Frangud", team_id=str(MACK), amount=5),
        PlayerGpEntry(name="Zed", team_id=None, amount=9),
        PlayerGpEntry(name="Ozzy", team_id=str(MINES), amount=9),
    ]
    await service.set_gp_players(EVENT, players)
    published = await service.published(EVENT, {str(MACK)})
    assert [(row.name, row.team_name, row.amount) for row in published.gp_players] == [
        ("Ozzy", "Mines", 9),
        ("Zed", None, 9),
        ("Frangud", "Mack", 5),
    ]
    with pytest.raises(NotFoundError):
        await service.set_gp_players(
            EVENT, [PlayerGpEntry(name="A", team_id=str(ObjectId()), amount=1)]
        )
    assert (await service.set_gp_players(EVENT, [])).gp_players == []


async def test_a_player_shows_their_character_tier_and_items(service: InfographicService) -> None:
    items = [
        PlayerGpItemEntry(name="Seers ring", quantity=2, amount=4),
        PlayerGpItemEntry(name="scythe of vitur", amount=1_600_000_000),
        PlayerGpItemEntry(name="Not an item", amount=1),
    ]
    listing = await service.set_gp_players(
        EVENT,
        [
            PlayerGpEntry(
                name="Ozzy", team_id=str(MINES), player_id=str(OZZY), amount=9, items=items
            ),
            PlayerGpEntry(name="Left", team_id=None, player_id=str(ObjectId()), amount=8),
        ],
    )
    ozzy, left = listing.gp_players
    assert (ozzy.player_id, ozzy.character_version, ozzy.tier) == (str(OZZY), "c1", "late")
    icons = "https://oldschool.runescape.wiki/images"
    assert [(item.name, item.quantity, item.amount, item.icon_url) for item in ozzy.items] == [
        ("scythe of vitur", 1, 1_600_000_000, f"{icons}/Scythe_of_Vitur.png"),
        ("Seers ring", 2, 4, f"{icons}/Seers_ring.png"),
        ("Not an item", 1, 1, None),
    ]
    assert (left.player_id, left.character_version, left.tier, left.items) == (None, None, None, [])


async def test_a_list_saved_before_the_items_still_shows(service: InfographicService) -> None:
    old = [{"name": "Zed", "team_id": None, "amount": 5}]
    await cast(FakeInfographics, service._infographics).set_player_gp(EVENT_ID, old)
    (zed,) = (await service.published(EVENT, set())).gp_players
    assert (zed.name, zed.player_id, zed.items) == ("Zed", None, [])


async def test_each_team_has_one_logo_public_only_for_podium_teams(
    service: InfographicService,
) -> None:
    first = await service.save_logo(EVENT, str(MACK), PNG, ADMIN)
    again = await service.save_logo(EVENT, str(MACK), JPEG, ADMIN)
    await service.save_logo(EVENT, str(MINES), PNG, ADMIN)
    assert (again.id, again.team_name) == (first.id, "Mack") and again.version != first.version
    assert len((await service.listing(EVENT)).logos) == 2
    published = await service.published(EVENT, {str(MACK)})
    assert [(logo.team_id, logo.version) for logo in published.logos] == [
        (str(MACK), again.version)
    ]
    assert await service.owner_team(EVENT, again.id) == str(MACK)
    await service.remove(EVENT, again.id)
    assert [logo.team_id for logo in (await service.listing(EVENT)).logos] == [str(MINES)]
    with pytest.raises(NotFoundError):
        await service.save_logo(EVENT, str(ObjectId()), PNG, ADMIN)
