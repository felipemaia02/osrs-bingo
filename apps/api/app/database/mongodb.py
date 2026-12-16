from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase

from app.core.config import Settings
from app.core.logging import get_logger, log_event

logger = get_logger(__name__)
MILLISECONDS_PER_SECOND = 1000


class DatabaseClient:
    """Async MongoDB client bound to a single database."""

    def __init__(self) -> None:
        self._motor_client: AsyncIOMotorClient | None = None  # type: ignore[type-arg]
        self._db_name: str = ""

    async def connect(self, settings: Settings) -> None:
        log_event(logger, 20, "database_connecting", database=settings.mongodb_database)
        # tz_aware: MongoDB stores UTC; without it dates come back naive and the API would send
        # them without an offset, so browsers would read UTC times as their local time.
        self._motor_client = AsyncIOMotorClient(
            settings.mongodb_url,
            tz_aware=True,
            maxPoolSize=settings.mongodb_max_pool_size,
            maxIdleTimeMS=settings.mongodb_max_idle_seconds * MILLISECONDS_PER_SECOND,
        )
        self._db_name = settings.mongodb_database
        await self._motor_client.admin.command("ping")
        log_event(logger, 20, "database_connected", database=self._db_name)

    async def disconnect(self) -> None:
        if self._motor_client is not None:
            self._motor_client.close()
            self._motor_client = None
            log_event(logger, 20, "database_disconnected")

    @property
    def database(self) -> AsyncIOMotorDatabase:  # type: ignore[type-arg]
        if self._motor_client is None:
            raise RuntimeError("Database client not initialized")
        return self._motor_client[self._db_name]
