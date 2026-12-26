"""Who can see and change a character image (feature 125)."""

from collections.abc import Iterator
from unittest.mock import AsyncMock

import pytest
from httpx import AsyncClient

from app.core.exceptions import AppException, NotFoundError
from app.main import app
from app.modules.administration.router import get_administration_service
from app.modules.administration.schemas import DirectoryUser
from app.modules.auth.dependencies import get_auth_service
from app.modules.auth.schemas import CurrentUser
from app.modules.profiles.character_routes import get_character_service
from app.modules.profiles.router import get_profile_service
from app.modules.profiles.schemas import BalanceTotals, ProfileResponse
from app.modules.scoring.router import get_scoring_service
from app.modules.submissions.images import PNG_SIGNATURE

ORIGIN = {"Origin": "http://localhost:5173"}
USER_ID = "66d000000000000000000002"
OTHER_ID = "66d000000000000000000003"
PNG = PNG_SIGNATURE + b"\x00" * 200_000
PROFILE = ProfileResponse(
    discord_id="1",
    username="Hal",
    timezone=None,
    activity=None,
    accounts=[],
    totals=BalanceTotals(boss_kc=0, ehb=0, counted=0, total=0, not_found=[]),
    character_version="v1",
)


@pytest.fixture
def services() -> Iterator[dict[str, AsyncMock]]:
    mocks = {name: AsyncMock() for name in ("auth", "characters", "profiles", "scoring", "admin")}
    mocks["auth"].current_user.return_value = user(is_admin=False)
    mocks["characters"].image.return_value = (None, PNG, "image/png")
    mocks["profiles"].get.return_value = PROFILE
    providers = {
        get_auth_service: "auth",
        get_character_service: "characters",
        get_profile_service: "profiles",
        get_scoring_service: "scoring",
        get_administration_service: "admin",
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
    return CurrentUser(id=USER_ID, discord_id="1", username="Hal", is_admin=is_admin)


async def test_a_player_manages_only_their_own_image(
    client: AsyncClient, services: dict[str, AsyncMock]
) -> None:
    sent = await client.post(
        "/profile/me/character", files={"image": ("me.png", PNG, "image/png")}, headers=ORIGIN
    )
    assert sent.status_code == 200 and sent.json()["character_version"] == "v1"
    services["characters"].upload.assert_awaited_once_with(USER_ID, PNG)

    seen = await client.get("/profile/me/character")
    assert (seen.content, seen.headers["cache-control"]) == (PNG, "no-store")
    removed = await client.delete("/profile/me/character", headers=ORIGIN)
    assert removed.status_code == 200
    services["characters"].remove.assert_awaited_once_with(USER_ID)

    path = f"/admin/users/{OTHER_ID}/character"
    assert (await client.get(path)).status_code == 403
    assert (await client.delete(path, headers=ORIGIN)).status_code == 403
    sent = await client.post(path, files={"image": ("me.png", PNG, "image/png")}, headers=ORIGIN)
    assert sent.status_code == 403


async def test_an_admin_sees_and_removes_any_image(
    client: AsyncClient, services: dict[str, AsyncMock]
) -> None:
    services["auth"].current_user.return_value = user(is_admin=True)
    path = f"/admin/users/{OTHER_ID}/character"

    assert (await client.get(path)).content == PNG
    assert (await client.delete(path, headers=ORIGIN)).status_code == 204
    services["characters"].remove.assert_awaited_once_with(OTHER_ID)
    assert (await client.get("/admin/users/nope/character")).status_code == 422


async def test_an_admin_uploads_an_image_for_a_known_user(
    client: AsyncClient, services: dict[str, AsyncMock]
) -> None:
    services["auth"].current_user.return_value = user(is_admin=True)
    services["admin"].user.return_value = DirectoryUser(
        id=OTHER_ID, discord_id="3", username="Player", is_admin=False, character_version="v2"
    )
    path = f"/admin/users/{OTHER_ID}/character"
    files = {"image": ("me.png", PNG, "image/png")}

    sent = await client.post(path, files=files, headers=ORIGIN)
    assert (sent.status_code, sent.json()["character_version"]) == (200, "v2")
    services["characters"].upload.assert_awaited_once_with(OTHER_ID, PNG)

    services["admin"].user.side_effect = NotFoundError("User")
    assert (await client.post(path, files=files, headers=ORIGIN)).status_code == 404
    services["characters"].upload.assert_awaited_once()


async def test_the_podium_character_is_public_only_with_its_version(
    client: AsyncClient, services: dict[str, AsyncMock]
) -> None:
    services["auth"].current_user.side_effect = AppException(401, "Log in")
    services["scoring"].podium_player.return_value = OTHER_ID

    shown = await client.get("/events/e1/podium/players/p1/character", params={"v": "abc"})
    assert shown.content == PNG
    services["characters"].image.assert_awaited_once_with(OTHER_ID, "abc")
    assert (await client.get("/events/e1/podium/players/p1/character")).status_code == 422

    services["scoring"].podium_player.side_effect = NotFoundError("Player")
    hidden = await client.get("/events/e1/podium/players/p1/character", params={"v": "abc"})
    assert hidden.status_code == 404


async def test_only_admins_see_a_character_in_the_preview(
    client: AsyncClient, services: dict[str, AsyncMock]
) -> None:
    services["scoring"].podium_player.return_value = OTHER_ID
    path = "/admin/events/e1/podium/players/p1/character"
    assert (await client.get(path, params={"v": "abc"})).status_code == 403

    services["auth"].current_user.return_value = user(is_admin=True)
    assert (await client.get(path, params={"v": "abc"})).content == PNG
    services["scoring"].podium_player.assert_awaited_once_with("e1", "p1", preview=True)
