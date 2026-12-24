"""What every route serving or changing a character image shares (feature 125)."""

from typing import Annotated

from fastapi import Depends, Request, status
from fastapi.responses import RedirectResponse, Response

from app.core.config import settings
from app.modules.profiles.characters import CharacterService
from app.modules.profiles.repository import ProfileRepository


async def get_character_service(request: Request) -> CharacterService:
    return CharacterService(
        ProfileRepository(request.app.state.db_client.database),
        request.app.state.screenshot_storage,
        settings.max_screenshot_bytes,
    )


CharacterServiceDependency = Annotated[CharacterService, Depends(get_character_service)]


def character_response(image: tuple[str | None, bytes | None, str]) -> Response:
    url, data, content_type = image
    if url is not None:
        return RedirectResponse(url, status_code=status.HTTP_307_TEMPORARY_REDIRECT)
    return Response(
        content=data, media_type=content_type, headers={"Cache-Control": "private, no-store"}
    )
