"""Each player's character image (feature 125): the podium shows the team captains' ones."""

from datetime import UTC, datetime
from uuid import uuid4

from bson import ObjectId

from app.core.exceptions import AppException, NotFoundError
from app.core.logging import get_logger, log_event
from app.core.storage import ScreenshotStorage
from app.modules.profiles.models import CharacterImage
from app.modules.profiles.repository import ProfileRepository
from app.modules.submissions.images import sniff_image_type

CHARACTER_PREFIX = "characters/"
# Formats with transparency only: the character stands over the podium.
CHARACTER_TYPES = {"image/png", "image/webp"}
CHARACTER_TOO_LARGE = "Character image is too large"
CHARACTER_INVALID = "Character image must be a PNG or WebP image"

logger = get_logger(__name__)


class CharacterService:
    def __init__(
        self, profiles: ProfileRepository, storage: ScreenshotStorage, max_bytes: int
    ) -> None:
        self._profiles = profiles
        self._storage = storage
        self._max_bytes = max_bytes

    async def upload(self, user_id: str, data: bytes) -> None:
        """Checks the image from its content and replaces the user's current one."""
        if len(data) > self._max_bytes:
            raise AppException(413, CHARACTER_TOO_LARGE)
        content_type = sniff_image_type(data)
        if content_type not in CHARACTER_TYPES:
            raise AppException(422, CHARACTER_INVALID)
        await self._profiles.get_or_create(user_id)
        await self._storage.put(_key(user_id), data, content_type)
        image: CharacterImage = {
            "content_type": content_type,
            "version": uuid4().hex,
            "updated_at": datetime.now(UTC),
        }
        await self._profiles.set_character(user_id, image)

    async def remove(self, user_id: str) -> None:
        if await self._current(user_id) is None:
            raise NotFoundError("Character image")
        # Hidden first: nobody gets the image any more even if the file can't be deleted now.
        await self._profiles.set_character(user_id, None)
        try:
            await self._storage.delete(_key(user_id))
        except AppException as error:
            log_event(logger, 40, "character_delete_failed", user_id=user_id, error=error.detail)

    async def image(
        self, user_id: str, version: str | None = None
    ) -> tuple[str | None, bytes | None, str]:
        """A signed URL or the bytes to serve, plus the content type. With `version`, only that
        exact upload is served."""
        current = await self._current(user_id)
        if current is None or (version is not None and version != current["version"]):
            raise NotFoundError("Character image")
        key = _key(user_id)
        url = await self._storage.signed_url(key)
        if url is not None:
            return url, None, current["content_type"]
        return None, await self._storage.read(key), current["content_type"]

    async def _current(self, user_id: str) -> CharacterImage | None:
        user = ObjectId(user_id)
        return (await self._profiles.characters([user])).get(user)


def _key(user_id: str) -> str:
    return f"{CHARACTER_PREFIX}{user_id}"
