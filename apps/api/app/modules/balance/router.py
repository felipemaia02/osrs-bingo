from typing import Annotated

from fastapi import APIRouter, Depends, Request

from app.modules.audit.decorator import audited
from app.modules.auth.dependencies import AdminDependency, UserDependency
from app.modules.balance.kc import RAIDS
from app.modules.balance.repository import BossKcSettingsRepository
from app.modules.balance.schemas import BossKcSettings, BossKcSettingsUpdate

router = APIRouter(prefix="/boss-kc-settings", tags=["team balance"])


def get_settings_repository(request: Request) -> BossKcSettingsRepository:
    return BossKcSettingsRepository(request.app.state.db_client.database)


SettingsDependency = Annotated[BossKcSettingsRepository, Depends(get_settings_repository)]


async def _response(settings: BossKcSettingsRepository) -> BossKcSettings:
    excluded = await settings.excluded()
    known = sorted({*await settings.known_bosses(), *excluded})
    return BossKcSettings(excluded=excluded, raids=list(RAIDS), known=known)


@router.get("", response_model=BossKcSettings)
async def get_boss_kc_settings(
    user: UserDependency, settings: SettingsDependency
) -> BossKcSettings:
    """Any signed-in user: profiles split raids and mark excluded bosses with it (039 FR-003,
    FR-004). Changing it stays admin-only."""
    return await _response(settings)


@router.put("", response_model=BossKcSettings)
@audited("settings.boss_kc_updated")
async def set_boss_kc_settings(
    payload: BossKcSettingsUpdate, admin: AdminDependency, settings: SettingsDependency
) -> BossKcSettings:
    await settings.set_excluded(payload.excluded, admin.id)
    return await _response(settings)
