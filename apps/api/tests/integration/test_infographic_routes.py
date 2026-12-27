"""Who can see and change the infographics (feature 126)."""

from collections.abc import Iterator
from unittest.mock import AsyncMock

import pytest
from httpx import AsyncClient

from app.core.exceptions import AppException, NotFoundError
from app.main import app
from app.modules.auth.dependencies import get_auth_service
from app.modules.auth.schemas import CurrentUser
from app.modules.infographics.router import get_infographic_service
from app.modules.infographics.schemas import (
    EventInfographics,
    FixedImage,
    SavedTeamLogo,
    SavedTileInfographic,
    TitledImage,
)
from app.modules.scoring.router import get_scoring_service
from app.modules.submissions.images import PNG_SIGNATURE

ORIGIN = {"Origin": "http://localhost:5173"}
# Larger than the default body limit: only the upload routes accept it.
PNG = PNG_SIGNATURE + b"\x00" * 200_000
FILE = {"image": ("mack-12.png", PNG, "image/png")}
STAT_FILES = {**FILE, "card": ("card.png", PNG, "image/png")}
ADMIN_BASE = "/admin/events/e1/infographics"


@pytest.fixture
def services() -> Iterator[dict[str, AsyncMock]]:
    mocks = {name: AsyncMock() for name in ("auth", "infographics", "scoring")}
    mocks["auth"].current_user.return_value = user(is_admin=True)
    mocks["infographics"].image.return_value = (None, PNG, "image/png")
    mocks["infographics"].owner_team.return_value = "t1"
    mocks["infographics"].listing.return_value = EventInfographics(tiles=[], images=[])
    mocks["infographics"].save_tile.return_value = SavedTileInfographic(
        id="i1", team_id="t1", position=12, version="v1", card_name="Barrows"
    )
    mocks["infographics"].add_stat.return_value = TitledImage(id="i2", title="GP", version="v1")
    mocks["infographics"].save_fixed.return_value = FixedImage(
        id="i3", slot="honourable", version="v1"
    )
    mocks["infographics"].update_stat.return_value = TitledImage(id="i2", title="EHB", version="v2")
    providers = {
        get_auth_service: "auth",
        get_infographic_service: "infographics",
        get_scoring_service: "scoring",
    }
    for provider, name in providers.items():
        app.dependency_overrides[provider] = override(mocks[name])
    try:
        yield mocks
    finally:
        for provider in providers:
            app.dependency_overrides.pop(provider, None)


def override(mock: AsyncMock):  # type: ignore[no-untyped-def]
    async def provide() -> AsyncMock:
        return mock

    return provide


def user(is_admin: bool) -> CurrentUser:
    return CurrentUser(id="u1", discord_id="1", username="Hal", is_admin=is_admin)


async def test_an_admin_uploads_and_lists(
    client: AsyncClient, services: dict[str, AsyncMock]
) -> None:
    sent = await client.post(f"{ADMIN_BASE}/tiles/t1/12", files=FILE, headers=ORIGIN)
    assert sent.status_code == 200 and sent.json()["version"] == "v1"
    assert services["infographics"].save_tile.await_args.args[:4] == ("e1", "t1", 12, PNG)

    added = await client.post(
        f"{ADMIN_BASE}/images", files=STAT_FILES, data={"title": "  GP  "}, headers=ORIGIN
    )
    assert added.status_code == 201
    assert services["infographics"].add_stat.await_args.args[:4] == ("e1", "GP", PNG, PNG)
    blank = await client.post(
        f"{ADMIN_BASE}/images", files=STAT_FILES, data={"title": "  "}, headers=ORIGIN
    )
    assert blank.status_code == 422
    no_card = await client.post(
        f"{ADMIN_BASE}/images", files=FILE, data={"title": "GP"}, headers=ORIGIN
    )
    assert no_card.status_code == 422
    assert (await client.get(ADMIN_BASE)).json() == {
        "tiles": [],
        "fixed": [],
        "images": [],
        "gp_made": [],
        "gp_players": [],
        "logos": [],
    }


async def test_an_admin_sends_fixed_images_and_changes_a_stat(
    client: AsyncClient, services: dict[str, AsyncMock]
) -> None:
    sent = await client.post(f"{ADMIN_BASE}/fixed/honourable", files=FILE, headers=ORIGIN)
    assert sent.status_code == 200 and sent.json()["slot"] == "honourable"
    services["infographics"].save_logo.return_value = SavedTeamLogo(
        id="l1", team_id="t1", version="v1", team_name="Mack"
    )
    logo = await client.post(f"{ADMIN_BASE}/logos/t1", files=FILE, headers=ORIGIN)
    assert logo.status_code == 200 and logo.json()["team_id"] == "t1"
    unknown = await client.post(f"{ADMIN_BASE}/fixed/other", files=FILE, headers=ORIGIN)
    assert unknown.status_code == 422

    path = f"{ADMIN_BASE}/images/i2"
    assert (await client.put(path, data={"title": "EHB"}, headers=ORIGIN)).status_code == 200
    assert services["infographics"].update_stat.await_args.args[:5] == (
        "e1",
        "i2",
        "EHB",
        None,
        None,
    )
    await client.put(path, data={"title": "EHB"}, files=FILE, headers=ORIGIN)
    assert services["infographics"].update_stat.await_args.args[3:5] == (PNG, None)


async def test_the_gp_must_be_a_whole_positive_amount(
    client: AsyncClient, services: dict[str, AsyncMock]
) -> None:
    services["infographics"].set_gp_made.return_value = EventInfographics(tiles=[], images=[])
    path = f"{ADMIN_BASE}/gp"
    amounts = {"t1": 3_480_000_000, "t2": None}
    sent = await client.put(path, json={"amounts": amounts}, headers=ORIGIN)
    assert sent.status_code == 200
    services["infographics"].set_gp_made.assert_awaited_once_with("e1", amounts)
    for wrong in (-1, 1.5, 10**16, "3.48B"):
        answer = await client.put(path, json={"amounts": {"t1": wrong}}, headers=ORIGIN)
        assert answer.status_code == 422


async def test_the_players_gp_list_is_checked(
    client: AsyncClient, services: dict[str, AsyncMock]
) -> None:
    services["infographics"].set_gp_players.return_value = EventInfographics(tiles=[], images=[])
    path = f"{ADMIN_BASE}/gp/players"

    item = {"name": "I" * 60, "quantity": 10**6, "amount": 10**15}

    def row(name: str, amount: int = 1, items: int = 0) -> dict[str, object]:
        return {
            "name": name,
            "team_id": None,
            "player_id": "6b2d5dc1f6508f9dd50f166b",
            "amount": amount,
            "items": [item] * items,
        }

    full = [row(f"Player name {n}", 10**15, items=50) for n in range(500)]
    assert (await client.put(path, json={"players": full}, headers=ORIGIN)).status_code == 200
    for wrong in (
        [*full, row("One more")],
        [row("Flock Cam"), row("flock_cam")],
        [row(" ")],
        [row("A", -1)],
        [row("A", items=51)],
        [{**row("A"), "items": [{"name": " ", "amount": 1}]}],
    ):
        answer = await client.put(path, json={"players": wrong}, headers=ORIGIN)
        assert answer.status_code == 422
    services["infographics"].set_gp_players.assert_awaited_once()


async def test_players_are_refused_everywhere(
    client: AsyncClient, services: dict[str, AsyncMock]
) -> None:
    services["auth"].current_user.return_value = user(is_admin=False)
    answers = [
        await client.get(ADMIN_BASE),
        await client.get(f"{ADMIN_BASE}/i1/image", params={"v": "v1"}),
        await client.post(f"{ADMIN_BASE}/tiles/t1/12", files=FILE, headers=ORIGIN),
        await client.post(
            f"{ADMIN_BASE}/images", files=STAT_FILES, data={"title": "GP"}, headers=ORIGIN
        ),
        await client.put(f"{ADMIN_BASE}/images/order", json={"ids": []}, headers=ORIGIN),
        await client.post(f"{ADMIN_BASE}/fixed/honourable", files=FILE, headers=ORIGIN),
        await client.post(f"{ADMIN_BASE}/logos/t1", files=FILE, headers=ORIGIN),
        await client.put(f"{ADMIN_BASE}/images/i2", data={"title": "GP"}, headers=ORIGIN),
        await client.get("/admin/events/e1/podium"),
        await client.put(f"{ADMIN_BASE}/gp", json={"amounts": {}}, headers=ORIGIN),
        await client.put(f"{ADMIN_BASE}/gp/players", json={"players": []}, headers=ORIGIN),
        await client.delete(f"{ADMIN_BASE}/i1", headers=ORIGIN),
    ]
    assert {answer.status_code for answer in answers} == {403}


async def test_visitors_open_an_image_only_while_the_podium_allows_it(
    client: AsyncClient, services: dict[str, AsyncMock]
) -> None:
    services["auth"].current_user.side_effect = AppException(401, "Log in")
    path = "/events/e1/podium/infographics/i1"

    assert (await client.get(path, params={"v": "v1"})).content == PNG
    services["scoring"].require_podium_team.assert_awaited_once_with("e1", "t1")
    assert (await client.get(path)).status_code == 422

    services["scoring"].require_podium_team.side_effect = NotFoundError("Team")
    assert (await client.get(path, params={"v": "v1"})).status_code == 404
