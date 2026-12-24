from pydantic import BaseModel, ConfigDict, StrictBool


class DirectoryUser(BaseModel):
    id: str
    discord_id: str
    username: str
    is_admin: bool
    # Main RSN from the player's profile, to recognize them (feature 055).
    rsn: str | None = None
    # Set when the user has a character image (feature 125).
    character_version: str | None = None


class UserDirectory(BaseModel):
    items: list[DirectoryUser]
    total: int
    offset: int
    limit: int
    admin_count: int


class RoleUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    is_admin: StrictBool
