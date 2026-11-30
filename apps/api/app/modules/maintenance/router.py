from fastapi import APIRouter, Response

from app.core.config import settings
from app.modules.maintenance.schemas import SiteStatus

router = APIRouter(tags=["infra"])


@router.get("/status", response_model=SiteStatus)
async def site_status(response: Response) -> SiteStatus:
    """Public: maintenance state with the admins' message, and site-wide look flags (080)."""
    response.headers["Cache-Control"] = "no-store"
    return SiteStatus(
        maintenance=settings.maintenance_mode,
        message=settings.maintenance_message,
        christmas_theme=settings.christmas_theme_enabled,
    )
