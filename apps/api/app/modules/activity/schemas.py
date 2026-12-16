from datetime import datetime

from pydantic import BaseModel


class TileWorker(BaseModel):
    player_id: str
    name: str
    since: datetime
    expires_at: datetime
    is_you: bool = False


class TileActivity(BaseModel):
    position: int
    players: list[TileWorker]


class TeamActivityResponse(BaseModel):
    """Who on the team is working on each tile (feature 061); tiles nobody works on are left out."""

    tiles: list[TileActivity]


class WorkedTile(BaseModel):
    position: int
    name: str
    progress: float
    requirement: float
    since: datetime


class MemberActivity(BaseModel):
    player_id: str
    name: str
    # Their oldest current mark; None when they aren't working on anything.
    since: datetime | None
    tiles: list[WorkedTile]


class TeamActivitySummary(BaseModel):
    """Every team member and the tiles they're working on (feature 122)."""

    team_id: str
    team_name: str
    members: list[MemberActivity]
