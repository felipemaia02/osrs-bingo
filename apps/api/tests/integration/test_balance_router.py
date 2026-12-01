from collections.abc import Iterator
from unittest.mock import AsyncMock

import pytest
from httpx import AsyncClient

from app.main import app
from app.modules.auth.dependencies import get_auth_service
from app.modules.auth.schemas import CurrentUser
from app.modules.balance.kc import RAIDS
from app.modules.balance.router import get_settings_repository

ORIGIN = {"Origin": "http://localhost:5173"}
PLAYER = CurrentUser(id="66d000000000000000000003", discord_id="3", username="iris", is_admin=False)


@pytest.fixture
def settings() -> Iterator[AsyncMock]:
    auth, repository = AsyncMock(), AsyncMock()
    auth.current_user.return_value = PLAYER
    repository.excluded.return_value = ["brutus"]
    repository.known_bosses.return_value = ["alchemical_hydra", "theatre_of_blood"]

    async def provide_auth() -> AsyncMock:
        return auth

    def provide_repository() -> AsyncMock:
        return repository

    app.dependency_overrides[get_auth_service] = provide_auth
    app.dependency_overrides[get_settings_repository] = provide_repository
    yield repository
    app.dependency_overrides.pop(get_auth_service, None)
    app.dependency_overrides.pop(get_settings_repository, None)


async def test_players_read_the_boss_kc_settings(client: AsyncClient, settings: AsyncMock) -> None:
    """Profiles split raids and mark excluded bosses with them (039 FR-003/FR-004)."""
    response = await client.get("/boss-kc-settings")

    assert response.status_code == 200
    assert response.json()["excluded"] == ["brutus"]
    assert response.json()["raids"] == list(RAIDS)


async def test_only_admins_change_the_boss_kc_settings(
    client: AsyncClient, settings: AsyncMock
) -> None:
    response = await client.put("/boss-kc-settings", json={"excluded": []}, headers=ORIGIN)

    assert response.status_code == 403
    settings.set_excluded.assert_not_awaited()
