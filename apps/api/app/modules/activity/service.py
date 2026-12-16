"""Who is working on which tile (features 061, 121, 122). Informational only: never changes
scoring."""

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from bson import ObjectId

from app.core.exceptions import AppException, NotFoundError
from app.modules.activity.repository import ActivityRepository
from app.modules.activity.schemas import (
    MemberActivity,
    TeamActivityResponse,
    TeamActivitySummary,
    TileActivity,
    TileWorker,
    WorkedTile,
)
from app.modules.auth.schemas import CurrentUser
from app.modules.events.repository import EventRepository
from app.modules.events.schemas import EventStatus
from app.modules.players.models import PlayerDocument
from app.modules.players.repository import PlayerRepository
from app.modules.players.schemas import ParticipantRole, RegistrationStatus
from app.modules.scoring.service import ScoringService, TileStanding
from app.modules.teams.models import TeamDocument
from app.modules.teams.repository import TeamRepository

MARK_LIFETIME = timedelta(days=7)
EVENT_NOT_ACTIVE = "Tiles can only be marked while the event is active"
NEEDS_TEAM = "Only players on a team can mark tiles"
UNKNOWN_TILE = "This tile isn't on the board"
TILE_COMPLETE = "This tile is already complete"
CAPTAINS_ONLY = "Only the team's captain can see the team's activity"


@dataclass(frozen=True)
class TeamMember:
    event_id: ObjectId
    team_id: ObjectId
    player_id: ObjectId
    role: str | None


@dataclass(frozen=True)
class LiveMark:
    mark: dict[str, Any]
    member: PlayerDocument


@dataclass(frozen=True)
class TeamMarks:
    members: list[PlayerDocument]
    marks: list[LiveMark]
    tiles: dict[int, TileStanding]


class ActivityService:
    def __init__(
        self,
        activity: ActivityRepository,
        events: EventRepository,
        players: PlayerRepository,
        teams: TeamRepository,
        scoring: ScoringService,
    ) -> None:
        self._activity = activity
        self._events = events
        self._players = players
        self._teams = teams
        self._scoring = scoring

    async def own_team(self, event_id: str, user: CurrentUser) -> TeamActivityResponse:
        member = await self._require_member(event_id, user)
        return await self._team(member.event_id, member.team_id, member.player_id)

    async def start(self, event_id: str, position: int, user: CurrentUser) -> TeamActivityResponse:
        member = await self._require_member(event_id, user)
        tile = (await self._scoring.team_tiles(event_id, str(member.team_id))).get(position)
        if tile is None:
            raise AppException(404, UNKNOWN_TILE)
        if tile.complete:
            raise AppException(409, TILE_COMPLETE)
        now = datetime.now(UTC)
        await self._activity.mark(
            member.event_id, member.team_id, member.player_id, position, now, now + MARK_LIFETIME
        )
        return await self._team(member.event_id, member.team_id, member.player_id)

    async def stop(self, event_id: str, position: int, user: CurrentUser) -> TeamActivityResponse:
        member = await self._require_member(event_id, user)
        await self._activity.unmark(member.event_id, member.team_id, member.player_id, position)
        return await self._team(member.event_id, member.team_id, member.player_id)

    async def any_team(self, event_id: str, team_id: str) -> TeamActivityResponse:
        """Read-only, for the admin ranking's team board (058)."""
        team = await self._require_team(event_id, team_id)
        return await self._team(team["event_id"], team["_id"], None)

    async def own_summary(self, event_id: str, user: CurrentUser) -> TeamActivitySummary:
        """The captain's own team (feature 122)."""
        member = await self._require_member(event_id, user)
        if member.role != ParticipantRole.CAPTAIN:
            raise AppException(403, CAPTAINS_ONLY)
        team = await self._require_team(event_id, str(member.team_id))
        return await self._summary(team)

    async def team_summary(self, event_id: str, team_id: str) -> TeamActivitySummary:
        """Any team, for admins (feature 122)."""
        return await self._summary(await self._require_team(event_id, team_id))

    async def _team(
        self, event_id: ObjectId, team_id: ObjectId, viewer: ObjectId | None
    ) -> TeamActivityResponse:
        tiles: dict[int, list[TileWorker]] = {}
        for live in (await self._live_marks(event_id, team_id)).marks:
            tiles.setdefault(live.mark["position"], []).append(
                _worker(live.mark, live.member, viewer)
            )
        return TeamActivityResponse(
            tiles=[
                TileActivity(
                    position=position, players=sorted(players, key=lambda item: not item.is_you)
                )
                for position, players in sorted(tiles.items())
            ]
        )

    async def _summary(self, team: TeamDocument) -> TeamActivitySummary:
        found = await self._live_marks(team["event_id"], team["_id"])
        worked: dict[ObjectId, list[WorkedTile]] = {}
        for live in found.marks:
            tile = found.tiles[live.mark["position"]]
            worked.setdefault(live.member["_id"], []).append(
                WorkedTile(
                    position=tile.position,
                    name=tile.name,
                    progress=tile.progress,
                    requirement=tile.requirement,
                    since=live.mark["since"],
                )
            )
        members = [
            _member_activity(member, worked.get(member["_id"], [])) for member in found.members
        ]
        members.sort(key=lambda item: (-len(item.tiles), item.name.casefold()))
        return TeamActivitySummary(
            team_id=str(team["_id"]), team_name=team["name"], members=members
        )

    async def _live_marks(self, event_id: ObjectId, team_id: ObjectId) -> TeamMarks:
        """Unexpired marks of players still on the team (061 BR-003). Marks on tiles the team
        completed are deleted for good (121): a reopened tile starts with nobody on it."""
        members = [
            player
            for player in await self._players.approved_with_team(str(event_id))
            if player["team_id"] == team_id
        ]
        by_id = {member["_id"]: member for member in members}
        tiles = await self._scoring.team_tiles(str(event_id), str(team_id))
        complete = {position for position, tile in tiles.items() if tile.complete}
        marks = await self._activity.for_team(event_id, team_id, datetime.now(UTC))
        finished = sorted({mark["position"] for mark in marks} & complete)
        if finished:
            await self._activity.clear(event_id, team_id, finished)
        return TeamMarks(
            members=members,
            marks=[
                LiveMark(mark=mark, member=by_id[mark["player_id"]])
                for mark in marks
                if mark["player_id"] in by_id
                and mark["position"] in tiles
                and mark["position"] not in complete
            ],
            tiles=tiles,
        )

    async def _require_member(self, event_id: str, user: CurrentUser) -> TeamMember:
        event = await self._events.get(event_id)
        if event is None:
            raise NotFoundError("Event")
        if event["status"] != EventStatus.ACTIVE:
            raise AppException(409, EVENT_NOT_ACTIVE)
        player = await self._players.get_for_user(event_id, user.id)
        team_id = player["team_id"] if player else None
        if player is None or player.get("status") != RegistrationStatus.APPROVED or not team_id:
            raise AppException(403, NEEDS_TEAM)
        return TeamMember(
            event_id=player["event_id"],
            team_id=team_id,
            player_id=player["_id"],
            role=player.get("role"),
        )

    async def _require_team(self, event_id: str, team_id: str) -> TeamDocument:
        team = await self._teams.get(event_id, team_id)
        if team is None:
            raise NotFoundError("Team")
        return team


def _worker(mark: dict[str, Any], member: PlayerDocument, viewer: ObjectId | None) -> TileWorker:
    return TileWorker(
        player_id=str(member["_id"]),
        name=member["display_name"],
        since=mark["since"],
        expires_at=mark["expires_at"],
        is_you=member["_id"] == viewer,
    )


def _member_activity(member: PlayerDocument, tiles: list[WorkedTile]) -> MemberActivity:
    return MemberActivity(
        player_id=str(member["_id"]),
        name=member["display_name"],
        since=min((tile.since for tile in tiles), default=None),
        tiles=tiles,
    )
