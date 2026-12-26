from dataclasses import dataclass, field, replace
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from fractions import Fraction
from typing import Any

from bson import ObjectId
from bson.errors import InvalidId

from app.core.exceptions import AppException, NotFoundError
from app.modules.auth.schemas import CurrentUser
from app.modules.boards.repository import BoardRepository
from app.modules.boards.schemas import BonusScoring
from app.modules.boards.service import board_bonus_cap, board_bonus_scoring
from app.modules.boards.shape import BoardShape, board_shape
from app.modules.events.models import EventDocument, finished_at
from app.modules.events.repository import EventRepository
from app.modules.events.schemas import EventStatus
from app.modules.players.models import PlayerDocument
from app.modules.players.repository import PlayerRepository
from app.modules.players.roster import to_roster_entry
from app.modules.players.schemas import ParticipantRole, RegistrationStatus
from app.modules.profiles.models import ProfileDocument
from app.modules.profiles.repository import ProfileRepository
from app.modules.profiles.tier import tier_info
from app.modules.scoring.adjustment_repository import AdjustmentRepository
from app.modules.scoring.engine import (
    ZERO,
    AcceptedDrop,
    LineBonuses,
    TeamScore,
    Tile,
    TileResult,
    added_progress,
    closest_lines,
    competition_positions,
    completed_tiles,
    contributions,
    decimal,
    drop_shares,
    max_total,
    same_item,
    score_team,
)
from app.modules.scoring.estimates import card_estimate
from app.modules.scoring.models import ProgressAdjustmentDocument
from app.modules.scoring.schemas import (
    DropProgressResponse,
    LineProgressResponse,
    PlayerContribution,
    PodiumContributor,
    PodiumDrop,
    PodiumResponse,
    PodiumTeam,
    PodiumTile,
    ProgressAdjustmentCreate,
    ProgressAdjustmentResponse,
    RankingResponse,
    RankingTeam,
    TeamDrop,
    TeamHomeResponse,
    TeamMember,
    TeamScoreResponse,
    TileProgressResponse,
)
from app.modules.submissions.repository import SubmissionRepository
from app.modules.teams.models import TeamDocument
from app.modules.teams.repository import TeamRepository

CONTRIBUTION_DECIMALS = 4
SCORE_NOT_AVAILABLE = "Team scores are available once the event is active"
NOT_ON_A_TEAM = "Only approved players with a team have a team score"
NOT_ON_A_TEAM_PAGE = "Only approved players with a team have a team page"
RECENT_DROPS_LIMIT = 10
TEAM_MEMBERS_LIMIT = 500
VISIBLE_STATUSES = {EventStatus.ACTIVE, EventStatus.FINISHED}
PODIUM_WINDOW = timedelta(days=7)
PODIUM_PLACES = 3
PODIUM_NOT_AVAILABLE = "The podium shows for 7 days after an event finishes"
PREVIEW_NOT_AVAILABLE = "The preview is available once the event is active"
ADJUSTMENT_CLOSED = "Progress can only be added or removed while the event is active"
ADJUSTMENT_TILE_COMPLETE = "This team already completed this tile"
PLAYER_NOT_ON_TEAM = "That player isn't on this team"
ADJUSTMENT_KEY = "manual-progress"
ADJUSTMENT_NAME = "Manual progress"


@dataclass(frozen=True)
class ScoringInputs:
    event: EventDocument
    tiles: list[Tile]
    shape: BoardShape
    drops: list[AcceptedDrop]
    bonuses: LineBonuses
    # (position, drop key) -> weight of the card now on that square (036).
    weights: dict[tuple[int, str], Decimal]
    # position -> card snapshot now on that square, for time estimates (060).
    cards: dict[int, dict[str, Any]] = field(default_factory=dict)
    bonus_scoring: BonusScoring = BonusScoring.COMPLETION

    @property
    def grid_count(self) -> int:
        return sum(1 for tile in self.tiles if not tile.bonus)


@dataclass(frozen=True)
class TileStanding:
    """One team's standing on one board square (features 121, 122)."""

    position: int
    name: str
    progress: float
    requirement: float
    complete: bool


@dataclass(frozen=True)
class PodiumCaptain:
    id: str | None = None
    name: str | None = None
    character_version: str | None = None


NO_CAPTAIN = PodiumCaptain()


def adjusted_drop(adjustment: ProgressAdjustmentDocument) -> AcceptedDrop:
    """Manual progress counts like an accepted drop (feature 114). Credited to nobody, it adds
    to the team only."""
    return AcceptedDrop(
        team_id=str(adjustment["team_id"]),
        player_id=str(adjustment["player_id"]) if adjustment["player_id"] else "",
        position=adjustment["position"],
        drop_key=ADJUSTMENT_KEY,
        drop_name=ADJUSTMENT_NAME,
        weight=decimal(adjustment["progress"]),
        quantity=1,
        submission_id=str(adjustment["_id"]),
    )


class ScoringService:
    """Loads one event's inputs and delegates every rule to `scoring.engine`."""

    def __init__(
        self,
        events: EventRepository,
        boards: BoardRepository,
        teams: TeamRepository,
        players: PlayerRepository,
        submissions: SubmissionRepository,
        adjustments: AdjustmentRepository | None = None,
        profiles: ProfileRepository | None = None,
    ) -> None:
        self._events = events
        self._boards = boards
        self._teams = teams
        self._players = players
        self._submissions = submissions
        # Manual progress (feature 114); None where no admin can add any (tests, tools).
        self._adjustments = adjustments
        # Characters and tiers on the podium (features 125, 127); None where no podium is shown.
        self._profiles = profiles

    async def own_team(self, event_id: str, user: CurrentUser) -> TeamScoreResponse:
        inputs = await self._inputs(event_id)
        if inputs.event["status"] not in VISIBLE_STATUSES:
            raise AppException(404, SCORE_NOT_AVAILABLE)
        team = await self._own_team(event_id, user, NOT_ON_A_TEAM)
        score = score_team(
            str(team["_id"]), inputs.tiles, inputs.shape, inputs.drops, inputs.bonuses
        )
        return self._team_response(inputs, team, score)

    async def team_score(self, event_id: str, team_id: str) -> TeamScoreResponse:
        """Any team's board progress, for admins (feature 058)."""
        inputs = await self._inputs(event_id)
        team = await self._teams.get(event_id, team_id)
        if team is None:
            raise NotFoundError("Team")
        score = score_team(team_id, inputs.tiles, inputs.shape, inputs.drops, inputs.bonuses)
        return self._team_response(inputs, team, score)

    async def own_team_home(self, event_id: str, user: CurrentUser) -> TeamHomeResponse:
        """The viewer's own team: members ranked by their points in it and the newest
        accepted drops (feature 050). The team always comes from the caller's registration;
        a draft event shows it too, with no points or drops yet (091)."""
        inputs = await self._inputs(event_id)
        team = await self._own_team(event_id, user, NOT_ON_A_TEAM_PAGE)
        team_key = str(team["_id"])
        # Only drops this team earned: a player who moved keeps them with the old team (EC-002).
        team_drops = [drop for drop in inputs.drops if drop.team_id == team_key]
        points = contributions(inputs.tiles, team_drops)
        drop_counts: dict[str, int] = {}
        for drop in (drop for drop in team_drops if not drop.shared):
            drop_counts[drop.player_id] = drop_counts.get(drop.player_id, 0) + 1
        documents, _ = await self._players.page(
            event_id,
            status=RegistrationStatus.APPROVED,
            assigned=None,
            search="",
            team_id=team_key,
            offset=0,
            limit=TEAM_MEMBERS_LIMIT,
        )
        roster = [to_roster_entry(document) for document in documents]
        positions = competition_positions(
            [(entry.id, points.get(entry.id, Fraction(0))) for entry in roster]
        )
        members = sorted(
            (
                TeamMember(
                    player_id=entry.id,
                    display_name=entry.display_name,
                    discord_username=entry.discord_username,
                    role=entry.role,
                    timezone=entry.timezone,
                    activity=entry.activity,
                    position=positions[entry.id][0],
                    tied=positions[entry.id][1],
                    points=round(float(points.get(entry.id, 0)), CONTRIBUTION_DECIMALS),
                    drop_count=drop_counts.get(entry.id, 0),
                )
                for entry in roster
            ),
            key=lambda member: (member.position, member.display_name.casefold()),
        )
        names = {member.player_id: member.display_name for member in members}
        return TeamHomeResponse(
            event_id=event_id,
            team_id=team_key,
            team_name=team["name"],
            team_color=team.get("color"),
            emblem_url=team.get("emblem_url"),
            members=members,
            recent_drops=await self._recent_drops(inputs, team["_id"], names),
        )

    async def _own_team(self, event_id: str, user: CurrentUser, refusal: str) -> TeamDocument:
        player = await self._players.get_for_user(event_id, user.id)
        team_id = player.get("team_id") if player else None
        if player is None or player.get("status") != RegistrationStatus.APPROVED or not team_id:
            raise AppException(403, refusal)
        team = await self._teams.get(event_id, str(team_id))
        if team is None:
            raise AppException(403, refusal)
        return team

    async def _recent_drops(
        self, inputs: ScoringInputs, team_id: ObjectId, names: dict[str, str]
    ) -> list[TeamDrop]:
        documents = await self._submissions.recent_accepted_drops(
            inputs.event["_id"], team_id, RECENT_DROPS_LIMIT
        )
        # Drops by players no longer on the team still show who got them.
        missing = [doc["player_id"] for doc in documents if str(doc["player_id"]) not in names]
        if missing:
            extra = await self._players.get_many(missing)
            names = {**names, **{str(key): value["display_name"] for key, value in extra.items()}}
        # A submission's points include its copies on collecting bonus cards (088).
        shares: dict[str, Fraction] = {}
        for drop, share in zip(inputs.drops, drop_shares(inputs.tiles, inputs.drops), strict=True):
            shares[drop.submission_id] = shares.get(drop.submission_id, Fraction(0)) + share
        rows = []
        for document in documents:
            # Drops no longer on the card (036) have no share and gave nothing.
            gained = shares.get(str(document["_id"]), Fraction(0))
            rows.append(
                TeamDrop(
                    submission_id=str(document["_id"]),
                    player_name=names.get(str(document["player_id"]), "—"),
                    card_name=document["card_name"],
                    drop_name=document.get("drop_name"),
                    quantity=document["quantity"],
                    points=round(float(gained), CONTRIBUTION_DECIMALS),
                    accepted_at=document.get("reviewed_at") or document["submitted_at"],
                )
            )
        return rows

    async def completed_tiles(self, event_id: str) -> set[tuple[str, int]]:
        """(team ID, position) of every tile a team has completed (feature 111)."""
        inputs = await self._inputs(event_id)
        return completed_tiles(inputs.tiles, inputs.drops)

    async def adjustments(self, event_id: str, team_id: str) -> list[ProgressAdjustmentResponse]:
        """A team's manual progress, newest first (feature 114)."""
        adjustments = self._require_adjustments()
        event = await self._require_event(event_id)
        team = await self._teams.get(event_id, team_id)
        if team is None:
            raise NotFoundError("Team")
        documents = await adjustments.for_team(event["_id"], team["_id"])
        return await self._adjustment_responses(event_id, documents)

    async def add_adjustment(
        self, event_id: str, team_id: str, payload: ProgressAdjustmentCreate, admin: CurrentUser
    ) -> ProgressAdjustmentResponse:
        """Feature 114: progress checked outside the site (raid completions, for one)."""
        adjustments = self._require_adjustments()
        event = await self._require_event(event_id)
        if event["status"] != EventStatus.ACTIVE:
            raise AppException(409, ADJUSTMENT_CLOSED)
        team = await self._teams.get(event_id, team_id)
        if team is None:
            raise NotFoundError("Team")
        inputs = await self._inputs(event_id)
        if not any(tile.position == payload.position for tile in inputs.tiles):
            raise NotFoundError("Board position")
        if (str(team["_id"]), payload.position) in completed_tiles(inputs.tiles, inputs.drops):
            raise AppException(409, ADJUSTMENT_TILE_COMPLETE)
        player_id = await self._credited_player(payload.player_id, team["_id"])
        document: ProgressAdjustmentDocument = {
            "_id": ObjectId(),
            "event_id": event["_id"],
            "team_id": team["_id"],
            "position": payload.position,
            "progress": payload.progress,
            "player_id": player_id,
            "reason": payload.reason,
            "created_by": admin.id,
            "created_by_name": admin.username,
            "created_at": datetime.now(UTC),
        }
        await adjustments.insert(document)
        [response] = await self._adjustment_responses(event_id, [document])
        return response

    async def remove_adjustment(
        self, adjustment_id: str, admin: CurrentUser
    ) -> ProgressAdjustmentResponse:
        adjustments = self._require_adjustments()
        document = await adjustments.get(adjustment_id)
        if document is None or "removed_at" in document:
            raise NotFoundError("Adjustment")
        event_id = str(document["event_id"])
        event = await self._require_event(event_id)
        if event["status"] != EventStatus.ACTIVE:
            raise AppException(409, ADJUSTMENT_CLOSED)
        removed = await adjustments.remove(document["_id"], admin.id)
        if removed is None:
            raise NotFoundError("Adjustment")
        [response] = await self._adjustment_responses(event_id, [removed])
        return response

    def _require_adjustments(self) -> AdjustmentRepository:
        assert self._adjustments is not None, "ScoringService built without adjustments"
        return self._adjustments

    async def _require_event(self, event_id: str) -> EventDocument:
        event = await self._events.get(event_id)
        if event is None:
            raise NotFoundError("Event")
        return event

    async def _credited_player(self, player_id: str | None, team_id: ObjectId) -> ObjectId | None:
        if player_id is None:
            return None
        try:
            object_id = ObjectId(player_id)
        except InvalidId as error:
            raise AppException(422, PLAYER_NOT_ON_TEAM) from error
        player = (await self._players.get_many([object_id])).get(object_id)
        if player is None or player.get("team_id") != team_id:
            raise AppException(422, PLAYER_NOT_ON_TEAM)
        return object_id

    async def _adjustment_responses(
        self, event_id: str, documents: list[ProgressAdjustmentDocument]
    ) -> list[ProgressAdjustmentResponse]:
        board = await self._boards.get_by_event(event_id)
        cards = {
            item["position"]: item["card"]["name"] for item in (board or {}).get("positions", [])
        }
        players = await self._players.get_many(
            [document["player_id"] for document in documents if document["player_id"] is not None]
        )
        return [
            ProgressAdjustmentResponse(
                id=str(document["_id"]),
                team_id=str(document["team_id"]),
                position=document["position"],
                card_name=cards.get(document["position"], "—"),
                progress=document["progress"],
                player_id=str(document["player_id"]) if document["player_id"] else None,
                player_name=(
                    players[document["player_id"]]["display_name"]
                    if document["player_id"] in players
                    else None
                ),
                reason=document["reason"],
                created_by_name=document["created_by_name"],
                created_at=document["created_at"],
            )
            for document in documents
        ]

    async def tile_progress(
        self, event_id: str, team_id: str, position: int
    ) -> tuple[float, float, bool] | None:
        """A team's progress, requirement and completion on one tile (review context, 035)."""
        inputs = await self._inputs(event_id)
        score = score_team(team_id, inputs.tiles, inputs.shape, inputs.drops, inputs.bonuses)
        result = score.tiles.get(position)
        if result is None:
            return None
        return float(result.progress), float(result.tile.requirement), result.complete

    async def team_tiles(self, event_id: str, team_id: str) -> dict[int, TileStanding]:
        """Every board square with the team's progress and completion (features 121, 122)."""
        inputs = await self._inputs(event_id)
        score = score_team(team_id, inputs.tiles, inputs.shape, inputs.drops, inputs.bonuses)
        return {
            position: TileStanding(
                position=position,
                name=inputs.cards[position]["name"],
                progress=float(result.progress),
                requirement=float(result.tile.requirement),
                complete=result.complete,
            )
            for position, result in score.tiles.items()
        }

    async def _ranked(
        self, inputs: ScoringInputs, event_id: str
    ) -> list[tuple[TeamDocument, TeamScore, int, bool]]:
        """Every team with its score and competition position, best first."""
        teams = await self._teams.list(event_id)
        scores = {
            str(team["_id"]): score_team(
                str(team["_id"]), inputs.tiles, inputs.shape, inputs.drops, inputs.bonuses
            )
            for team in teams
        }
        positions = competition_positions([(key, score.total) for key, score in scores.items()])
        ranked = sorted(teams, key=lambda team: positions[str(team["_id"])][0])
        return [(team, scores[str(team["_id"])], *positions[str(team["_id"])]) for team in ranked]

    async def podium(
        self, event_id: str, now: datetime | None = None, *, preview: bool = False
    ) -> PodiumResponse:
        """Top 3 of a finished event with their board, public during PODIUM_WINDOW (071, 125;
        revises 005). `preview` is for administrators: any event past its draft (127)."""
        inputs = await self._inputs(event_id)
        ended = podium_shown(inputs.event, now, preview=preview)
        assigned = await self._players.list_assigned(event_id)
        names: dict[str, list[str]] = {}
        for player in sorted(assigned, key=lambda item: item["display_name"].lower()):
            names.setdefault(str(player["team_id"]), []).append(player["display_name"])
        captains = {
            str(player["team_id"]): player
            for player in assigned
            if player.get("role") == ParticipantRole.CAPTAIN
        }
        ranked = [row for row in await self._ranked(inputs, event_id) if row[2] <= PODIUM_PLACES]
        podium_ids = {str(team["_id"]) for team, *_ in ranked}
        profiles = await self._profiles_of(
            [player for player in assigned if str(player["team_id"]) in podium_ids]
        )
        podium_captains = {
            key: PodiumCaptain(
                id=str(captain["_id"]),
                name=captain["display_name"],
                character_version=character_version(profiles.get(str(captain["_id"]))),
            )
            for key, captain in captains.items()
        }
        drops = await self._podium_drops(inputs, assigned, podium_ids)
        pending = await self._submissions.pending_counts(inputs.event["_id"])
        return PodiumResponse(
            event_id=event_id,
            event_name=inputs.event["name"],
            start_at=inputs.event["start_at"],
            end_at=inputs.event["end_at"],
            finished_at=ended,
            final=not any(pending.values()),
            teams=[
                PodiumTeam(
                    position=position,
                    tied=tied,
                    team_id=str(team["_id"]),
                    team_name=team["name"],
                    team_color=team.get("color"),
                    total=float(score.total),
                    completed_tiles=score.completed_tiles,
                    completed_lines=len(score.completed_rows) + len(score.completed_columns),
                    members=names.get(str(team["_id"]), []),
                    captain=podium_captains.get(str(team["_id"]), NO_CAPTAIN).name,
                    captain_id=podium_captains.get(str(team["_id"]), NO_CAPTAIN).id,
                    character_version=podium_captains.get(
                        str(team["_id"]), NO_CAPTAIN
                    ).character_version,
                    tiles=[
                        podium_tile(result, drops.get((str(team["_id"]), tile_position), []))
                        for tile_position, result in sorted(score.tiles.items())
                    ],
                )
                for team, score, position, tied in ranked
            ],
            contributors=podium_contributors(
                await self._contributions(inputs, assigned), podium_ids, profiles
            ),
        )

    async def require_podium_team(
        self, event_id: str, team_id: str | None, now: datetime | None = None
    ) -> None:
        """404 unless the podium is public now and `team_id`, when given, is on it (126)."""
        podium_finished_at(await self._require_event(event_id), now)
        if team_id is None:
            return
        ranked = await self._ranked(await self._inputs(event_id), event_id)
        if not any(str(row[0]["_id"]) == team_id and row[2] <= PODIUM_PLACES for row in ranked):
            raise NotFoundError("Team")

    async def podium_player(
        self,
        event_id: str,
        player_id: str,
        now: datetime | None = None,
        *,
        preview: bool = False,
    ) -> str:
        """The user id of a player on a team while the podium shows (features 125, 127). Only
        the podium's own answer gives the image version needed to see their character."""
        podium_shown(await self._require_event(event_id), now, preview=preview)
        for player in await self._players.list_assigned(event_id):
            if str(player["_id"]) == player_id and "user_id" in player:
                return str(player["user_id"])
        raise NotFoundError("Player")

    async def _profiles_of(self, players: list[PlayerDocument]) -> dict[str, ProfileDocument]:
        """Player id -> their profile, for players with an account on the site."""
        users = {str(player["_id"]): player["user_id"] for player in players if "user_id" in player}
        if self._profiles is None or not users:
            return {}
        profiles = await self._profiles.showcase(list(users.values()))
        return {key: profiles[user] for key, user in users.items() if user in profiles}

    async def _podium_drops(
        self, inputs: ScoringInputs, assigned: list[PlayerDocument], team_ids: set[str]
    ) -> dict[tuple[str, int], list[PodiumDrop]]:
        """(team, position) -> the drops that added progress there, per player and drop (125)."""
        counted = [
            (drop, added)
            for drop, added in zip(
                inputs.drops, added_progress(inputs.tiles, inputs.drops), strict=True
            )
            if added > 0 and drop.team_id in team_ids
        ]
        players = await self._with_missing_players(
            assigned, {drop.player_id for drop, _ in counted}
        )
        rows: dict[tuple[str, int], dict[tuple[str, str], PodiumDrop]] = {}
        for drop, added in counted:
            manual = drop.drop_key == ADJUSTMENT_KEY
            player = players.get(drop.player_id)
            row = rows.setdefault((drop.team_id, drop.position), {}).setdefault(
                (drop.player_id, drop.drop_key),
                PodiumDrop(
                    name=None if manual else drop.drop_name,
                    player=player["display_name"] if player else None,
                    quantity=0,
                    progress=0,
                    manual=manual,
                ),
            )
            row.quantity += drop.quantity
            row.progress = round(row.progress + float(added), CONTRIBUTION_DECIMALS)
        return {key: list(tile_rows.values()) for key, tile_rows in rows.items()}

    async def _with_missing_players(
        self, assigned: list[PlayerDocument], player_ids: set[str]
    ) -> dict[str, PlayerDocument]:
        """The assigned players plus anyone else with accepted drops, by id."""
        players = {str(player["_id"]): player for player in assigned}
        missing = [key for key in player_ids if key and key not in players]
        if missing:
            extra = await self._players.get_many([ObjectId(key) for key in missing])
            players.update({str(key): value for key, value in extra.items()})
        return players

    async def ranking(self, event_id: str) -> RankingResponse:
        inputs = await self._inputs(event_id)
        assigned = await self._players.list_assigned(event_id)
        members: dict[str, int] = {}
        for player in assigned:
            members[str(player["team_id"])] = members.get(str(player["team_id"]), 0) + 1

        pending = await self._submissions.pending_by_team(inputs.event["_id"])
        team_rows = []
        for team, score, position, tied in await self._ranked(inputs, event_id):
            key = str(team["_id"])
            team_rows.append(
                RankingTeam(
                    position=position,
                    tied=tied,
                    team_id=key,
                    team_name=team["name"],
                    team_color=team.get("color"),
                    member_count=members.get(key, 0),
                    total=float(score.total),
                    tile_points=float(score.tile_points),
                    completed_tiles=score.completed_tiles,
                    completed_rows=len(score.completed_rows),
                    row_points=float(score.row_points),
                    completed_columns=len(score.completed_columns),
                    column_points=float(score.column_points),
                    bonus_points=float(score.bonus_points),
                    completed_bonus=score.completed_bonus,
                    pending_submissions=pending.get(key, 0),
                )
            )
        return RankingResponse(
            event_id=event_id,
            event_name=inputs.event["name"],
            event_status=inputs.event["status"],
            rows=inputs.shape.rows,
            columns=inputs.shape.columns,
            tile_count=inputs.grid_count,
            bonus_count=len(inputs.tiles) - inputs.grid_count,
            row_bonus=inputs.bonuses.row,
            column_bonus=inputs.bonuses.column,
            teams=team_rows,
            players=await self._contributions(inputs, assigned),
            calculated_at=datetime.now(UTC),
        )

    async def _contributions(
        self, inputs: ScoringInputs, assigned: list[PlayerDocument]
    ) -> list[PlayerContribution]:
        """Every approved player with a team, plus anyone else who has accepted drops."""
        totals = contributions(inputs.tiles, inputs.drops)
        players = await self._with_missing_players(assigned, set(totals))
        rows = [
            PlayerContribution(
                player_id=key,
                display_name=player["display_name"],
                team_id=str(player["team_id"]) if player.get("team_id") else None,
                contribution=round(float(totals.get(key, 0)), CONTRIBUTION_DECIMALS),
            )
            for key, player in players.items()
        ]
        return sorted(rows, key=lambda row: (-row.contribution, row.display_name.casefold()))

    async def _inputs(self, event_id: str) -> ScoringInputs:
        event = await self._events.get(event_id)
        if event is None:
            raise NotFoundError("Event")
        board = await self._boards.get_by_event(event_id)
        positions = board.get("positions", []) if board else []
        bonus_scoring = board_bonus_scoring(board) if board else BonusScoring.COMPLETION
        cap = decimal(board_bonus_cap(board)) if board else ZERO
        tiles = [to_tile(item, bonus_scoring, cap) for item in positions]
        # A square fixed during the event (036) scores every accepted drop with its card's
        # current weight; drops no longer on the card stop counting.
        weights = current_weights(positions)
        card_drops = {
            (item["position"], drop["key"]): drop
            for item in positions
            for drop in item["card"].get("drops", [])
        }
        collectors = [
            item
            for item in positions
            if item.get("bonus") and item["card"].get("collects_board_drops")
        ]
        # Submission (and adjustment) order decides what fits under a cap (087, 112).
        entries: list[tuple[ObjectId, list[AcceptedDrop]]] = []
        for document in await self._submissions.accepted_drops(event["_id"]):
            key = (document["position"], document["drop_key"] or "")
            if key not in weights:
                continue
            accepted = AcceptedDrop(
                team_id=str(document["team_id"]),
                player_id=str(document["player_id"]),
                position=document["position"],
                drop_key=key[1],
                drop_name=document["drop_name"] or "",
                weight=weights[key],
                quantity=document["quantity"],
                submission_id=str(document["_id"]),
            )
            # Right after the original, so a bonus cap still follows submission order (087).
            entries.append(
                (document["_id"], [accepted, *shared_copies(accepted, card_drops[key], collectors)])
            )
        if self._adjustments is not None:
            entries.extend(
                (adjustment["_id"], [adjusted_drop(adjustment)])
                for adjustment in await self._adjustments.active(event["_id"])
            )
        entries.sort(key=lambda entry: entry[0])
        drops = [drop for _, group in entries for drop in group]
        return ScoringInputs(
            event=event,
            tiles=tiles,
            shape=board_shape(board),
            drops=drops,
            weights=weights,
            cards={item["position"]: item["card"] for item in positions},
            bonus_scoring=bonus_scoring,
            bonuses=LineBonuses(
                row=board.get("row_bonus") if board else None,
                column=board.get("column_bonus") if board else None,
            ),
        )

    @staticmethod
    def _team_response(
        inputs: ScoringInputs, team: TeamDocument, score: TeamScore
    ) -> TeamScoreResponse:
        return TeamScoreResponse(
            event_id=str(inputs.event["_id"]),
            team_id=str(team["_id"]),
            team_name=team["name"],
            team_color=team.get("color"),
            total=float(score.total),
            rows=inputs.shape.rows,
            columns=inputs.shape.columns,
            tile_points=float(score.tile_points),
            completed_tiles=score.completed_tiles,
            tile_count=inputs.grid_count,
            bonus_points=float(score.bonus_points),
            completed_bonus=score.completed_bonus,
            bonus_count=len(inputs.tiles) - inputs.grid_count,
            completed_rows=score.completed_rows,
            completed_columns=score.completed_columns,
            row_points=float(score.row_points),
            column_points=float(score.column_points),
            row_bonus=inputs.bonuses.row,
            column_bonus=inputs.bonuses.column,
            bonus_scoring=inputs.bonus_scoring,
            tiles=[
                TileProgressResponse(
                    position=result.tile.position,
                    row=result.tile.row,
                    column=result.tile.column,
                    bonus=result.tile.bonus,
                    progress=float(result.progress),
                    requirement=float(result.tile.requirement),
                    complete=result.complete,
                    points=float(result.points),
                    remaining_estimate=(
                        None
                        if result.complete
                        else card_estimate(
                            inputs.cards.get(result.tile.position, {}),
                            result.tile.requirement - result.progress,
                        )
                    ),
                    drops=[
                        DropProgressResponse(
                            drop_key=count.drop_key,
                            drop_name=count.drop_name,
                            count=count.count,
                            progress=float(count.progress),
                        )
                        for count in result.drops.values()
                    ],
                )
                for result in sorted(score.tiles.values(), key=lambda item: item.tile.position)
            ],
            max_total=float(max_total(inputs.tiles, inputs.shape, inputs.bonuses)),
            closest_lines=[
                LineProgressResponse(
                    axis=line.axis,
                    line=line.line,
                    completed=line.completed,
                    total=line.total,
                    bonus=line.bonus,
                )
                for line in closest_lines(score, inputs.shape, inputs.bonuses)
            ],
            calculated_at=datetime.now(UTC),
        )


def podium_finished_at(event: EventDocument, now: datetime | None = None) -> datetime:
    """When the event finished; 404 before that and once PODIUM_WINDOW has passed."""
    ended = finished_at(event)
    if ended is None or (now or datetime.now(UTC)) - ended.replace(tzinfo=UTC) > PODIUM_WINDOW:
        raise AppException(404, PODIUM_NOT_AVAILABLE)
    return ended


def podium_shown(
    event: EventDocument, now: datetime | None = None, *, preview: bool = False
) -> datetime | None:
    """When the event finished. Refused outside the public window or, in a preview, for drafts."""
    if not preview:
        return podium_finished_at(event, now)
    if event["status"] not in VISIBLE_STATUSES:
        raise AppException(409, PREVIEW_NOT_AVAILABLE)
    return finished_at(event)


def character_version(profile: ProfileDocument | None) -> str | None:
    image = profile.get("character") if profile else None
    return image["version"] if image else None


def podium_contributors(
    rows: list[PlayerContribution], team_ids: set[str], profiles: dict[str, ProfileDocument]
) -> list[PodiumContributor]:
    """The podium teams' players in the ranking's order (feature 127)."""
    shown = [(row, row.team_id) for row in rows if row.team_id in team_ids]
    totals: dict[str | None, float] = {}
    for row, team_id in shown:
        totals[team_id] = totals.get(team_id, 0) + row.contribution
    contributors = []
    for row, team_id in shown:
        profile = profiles.get(row.player_id)
        contributors.append(
            PodiumContributor(
                player_id=row.player_id,
                display_name=row.display_name,
                team_id=team_id or "",
                contribution=row.contribution,
                team_share=row.contribution / totals[team_id] if totals[team_id] else 0,
                tier=(
                    tier_info(profile.get("accounts", []), profile.get("tier_override")).tier
                    if profile
                    else None
                ),
                character_version=character_version(profile),
            )
        )
    return contributors


def podium_tile(result: TileResult, drops: list[PodiumDrop]) -> PodiumTile:
    return PodiumTile(
        position=result.tile.position,
        complete=result.complete,
        # Progress past the cap gives nothing (087): show the points the card really gives.
        progress=float(result.points if result.tile.per_drop else result.progress),
        requirement=float(result.tile.requirement),
        drops=drops,
    )


def to_tile(item: dict[str, Any], bonus_scoring: BonusScoring, cap: Decimal) -> Tile:
    """A board square as the engine scores it; per-drop bonus cards (087) aim at the cap."""
    bonus = bool(item.get("bonus", False))
    if bonus and bonus_scoring is BonusScoring.PER_DROP:
        return Tile(
            position=item["position"],
            row=item["row"],
            column=item["column"],
            score=cap,
            requirement=cap,
            bonus=True,
            per_drop=True,
        )
    return Tile(
        position=item["position"],
        row=item["row"],
        column=item["column"],
        score=decimal(item["card"]["tile_score"]),
        requirement=decimal(item["card"]["completion_requirement"]),
        bonus=bonus,
    )


def shared_copies(
    accepted: AcceptedDrop, card_drop: dict[str, Any], collectors: list[dict[str, Any]]
) -> list[AcceptedDrop]:
    """The accepted drop again on every other bonus card that collects board drops and lists
    the same item, with that card's weight (088)."""
    copies = []
    for item in collectors:
        if item["position"] == accepted.position:
            continue
        match = next(
            (drop for drop in item["card"].get("drops", []) if same_item(card_drop, drop)), None
        )
        if match is not None:
            copies.append(
                replace(
                    accepted,
                    position=item["position"],
                    drop_key=match["key"],
                    drop_name=match["name"],
                    weight=decimal(match["progress_weight"]),
                    shared=True,
                )
            )
    return copies


def current_weights(positions: list[dict[str, Any]]) -> dict[tuple[int, str], Decimal]:
    """(position, drop key) -> progress weight of the card now on that square."""
    return {
        (item["position"], drop["key"]): decimal(drop["progress_weight"])
        for item in positions
        for drop in item["card"].get("drops", [])
    }
