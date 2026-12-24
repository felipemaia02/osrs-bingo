"""Each player's character image (feature 125)."""

from pathlib import Path
from typing import Any, cast
from unittest.mock import AsyncMock

import pytest
from bson import ObjectId

from app.core.exceptions import AppException, NotFoundError
from app.core.storage import LocalScreenshotStorage
from app.modules.profiles.characters import CharacterService
from app.modules.profiles.repository import ProfileRepository
from app.modules.submissions.images import JPEG_SIGNATURE, PNG_SIGNATURE

PNG = PNG_SIGNATURE + b"\x00" * 64
WEBP = b"RIFF\x00\x00\x00\x00WEBP" + b"\x00" * 64
USER = str(ObjectId())
MAX_BYTES = 1024


class FakeProfiles:
    """Keeps the character images in memory."""

    def __init__(self) -> None:
        self.images: dict[ObjectId, Any] = {}

    async def get_or_create(self, user_id: str) -> None:
        return None

    async def set_character(self, user_id: str, image: Any) -> None:
        self.images[ObjectId(user_id)] = image

    async def characters(self, user_ids: list[ObjectId]) -> dict[ObjectId, Any]:
        return {key: self.images[key] for key in user_ids if self.images.get(key)}


@pytest.fixture
def profiles() -> FakeProfiles:
    return FakeProfiles()


def service_for(profiles: FakeProfiles, storage: Any) -> CharacterService:
    return CharacterService(cast(ProfileRepository, profiles), storage, MAX_BYTES)


async def test_replacing_the_image_keeps_one_file_with_a_new_version(
    profiles: FakeProfiles, tmp_path: Path
) -> None:
    service = service_for(profiles, LocalScreenshotStorage(tmp_path))

    await service.upload(USER, PNG)
    first = profiles.images[ObjectId(USER)]["version"]
    await service.upload(USER, WEBP)
    second = profiles.images[ObjectId(USER)]["version"]

    assert await service.image(USER) == (None, WEBP, "image/webp")
    assert await service.image(USER, second) == (None, WEBP, "image/webp")
    with pytest.raises(NotFoundError):
        await service.image(USER, first)
    assert len(list((tmp_path / "characters").iterdir())) == 1


@pytest.mark.parametrize(
    ("data", "status_code"),
    [(JPEG_SIGNATURE + b"\x00" * 64, 422), (b"GIF89a", 422), (PNG + b"\x00" * MAX_BYTES, 413)],
)
async def test_a_refused_file_keeps_the_current_image(
    profiles: FakeProfiles, tmp_path: Path, data: bytes, status_code: int
) -> None:
    service = service_for(profiles, LocalScreenshotStorage(tmp_path))
    await service.upload(USER, PNG)

    with pytest.raises(AppException) as error:
        await service.upload(USER, data)

    assert error.value.status_code == status_code
    assert (await service.image(USER))[1] == PNG


async def test_removing_deletes_the_file(profiles: FakeProfiles, tmp_path: Path) -> None:
    service = service_for(profiles, LocalScreenshotStorage(tmp_path))
    await service.upload(USER, PNG)

    await service.remove(USER)

    assert not list((tmp_path / "characters").iterdir())
    with pytest.raises(NotFoundError):
        await service.image(USER)
    with pytest.raises(NotFoundError):
        await service.remove(USER)


async def test_the_image_is_hidden_even_if_the_file_cannot_be_deleted(
    profiles: FakeProfiles,
) -> None:
    storage = AsyncMock()
    storage.delete.side_effect = AppException(503, "down")
    service = service_for(profiles, storage)
    await service.upload(USER, PNG)

    await service.remove(USER)

    with pytest.raises(NotFoundError):
        await service.image(USER)
