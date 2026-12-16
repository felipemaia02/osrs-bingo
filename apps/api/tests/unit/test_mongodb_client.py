from unittest.mock import AsyncMock, MagicMock, patch

from app.core.config import Settings
from app.database.mongodb import DatabaseClient


async def test_dates_come_back_timezone_aware() -> None:
    motor = MagicMock()
    motor.return_value.admin.command = AsyncMock()

    with patch("app.database.mongodb.AsyncIOMotorClient", motor):
        await DatabaseClient().connect(Settings())

    assert motor.call_args.kwargs["tz_aware"] is True


async def test_the_connection_pool_is_small_and_closes_idle_connections() -> None:
    """123: every open connection costs MongoDB memory."""
    motor = MagicMock()
    motor.return_value.admin.command = AsyncMock()
    settings = Settings(mongodb_max_pool_size=7, mongodb_max_idle_seconds=60)

    with patch("app.database.mongodb.AsyncIOMotorClient", motor):
        await DatabaseClient().connect(settings)

    assert motor.call_args.kwargs["maxPoolSize"] == 7
    assert motor.call_args.kwargs["maxIdleTimeMS"] == 60_000
