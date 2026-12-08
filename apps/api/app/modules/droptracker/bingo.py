"""Phase 2 of the DropTracker integration (feature 030): drops into the review queue.

Every automatic drop starts Pending; admins accept or reject it like a manual one.
"""

from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

from bson import ObjectId

from app.modules.boards.repository import BoardRepository
from app.modules.boards.schemas import BoardStatus
from app.modules.droptracker.repository import DropRepository
from app.modules.events.models import EventDocument
from app.modules.events.repository import EventRepository
from app.modules.events.schemas import EventStatus
from app.modules.items.names import normalize_name
from app.modules.players.models import PlayerDocument
from app.modules.players.repository import PlayerRepository
from app.modules.profiles.schemas import normalize_rsn
from app.modules.scoring.service import ScoringService
from app.modules.submissions.models import SubmissionDocument
from app.modules.submissions.repository import SubmissionRepository
from app.modules.submissions.schemas import SubmissionKind, SubmissionSource, SubmissionStatus

BATCH_SIZE = 1000
SCREENSHOT_TYPE = "image/png"
# Feature 108: one drop counts once, however many items it gave (a set of 2 metal sheets).
SUBMISSION_QUANTITY = 1
# Feature 102: a manual submission sent this long after the drop is the same drop. DropTracker
# publishes ~1 h late, so players often send by hand first.
MANUAL_CONFIRM_WINDOW = timedelta(hours=3)
# Clocks differ a little between DropTracker and us: a manual sent just "before" still counts.
CLOCK_TOLERANCE = timedelta(minutes=5)


class Outcome:
    CREATED = "created"
    NOT_IN_EVENT = "not_in_event"
    NO_CARD = "no_card"
    # Older runs (030) skipped drops sent manually; kept so their stored outcome still reads.
    MANUAL_DUPLICATE = "manual_duplicate"
    # Received before the player was placed in their team (late join, feature 037).
    BEFORE_TEAM = "before_team"
    # The same DropTracker drop was already a submission (unique drop ID).
    ALREADY_IMPORTED = "already_imported"
    OUTSIDE_WINDOW = "outside_window"
    # Confirmed a drop the player had already sent by hand (feature 102).
    CONFIRMED_MANUAL = "confirmed_manual"
    # Feature 111: the team already completed every tile it fits.
    TILE_COMPLETE = "tile_complete"
    # Feature 111: received before the player sent the card's pre-verification.
    BEFORE_PREVERIFICATION = "before_preverification"


# Whether a fetched drop is worth storing (feature 094).
DropFilter = Callable[[dict[str, Any]], bool]


def keep_nothing(_drop: dict[str, Any]) -> bool:
    return False


@dataclass(frozen=True)
class CardMatch:
    slot: dict[str, Any]
    drop: dict[str, Any]


def _utc(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


@dataclass(frozen=True)
class OpenTiles:
    """What keeps a drop off a tile during one run (feature 111)."""

    # (team ID, position) of the tiles a team has completed.
    completed: set[tuple[str, int]]
    # When each (player, position) sent its pre-verification: the starting point.
    preverified_at: dict[tuple[ObjectId, int], datetime]

    def refusal(self, match: CardMatch, player: PlayerDocument, received: datetime) -> str | None:
        position = match.slot["position"]
        if (str(player["team_id"]), position) in self.completed:
            return Outcome.TILE_COMPLETE
        if match.slot["card"].get("requires_preverification"):
            sent = self.preverified_at.get((player["_id"], position))
            if sent is None or received < _utc(sent):
                return Outcome.BEFORE_PREVERIFICATION
        return None


class CardIndex:
    """The board's accepted drops by item ID and by name (030, IDs since 033).

    A card drop linked to OSRS items matches their IDs; it also matches by name when it accepts
    any version of the item (that covers noted drops, which have their own ID). Free-text drops
    match by name or alias only.
    """

    def __init__(self, positions: list[dict[str, Any]]) -> None:
        self._by_id: dict[int, list[CardMatch]] = {}
        self._by_name: dict[str, list[CardMatch]] = {}
        for slot in positions:
            for drop in slot["card"].get("drops", []):
                match = CardMatch(slot, drop)
                item_ids = drop.get("item_ids") or []
                for item_id in item_ids:
                    self._by_id.setdefault(int(item_id), []).append(match)
                if item_ids and not drop.get("match_by_name", True):
                    continue
                for name in {drop["name"], *drop.get("aliases", [])}:
                    self._by_name.setdefault(normalize_name(name), []).append(match)

    def lookup(self, drop: dict[str, Any]) -> list[CardMatch]:
        item_id = drop.get("item_id")
        found = [
            *(self._by_id.get(int(item_id), []) if item_id is not None else []),
            *self._by_name.get(normalize_name(drop.get("item_name")), []),
        ]
        quantity = int(drop.get("quantity") or 1)
        unique: dict[tuple[int, str], CardMatch] = {}
        npc = drop.get("npc_name")
        for match in found:
            if not accepts_quantity(match.drop, quantity) or not comes_from(match.drop, npc):
                continue
            unique.setdefault((match.slot["position"], match.drop["key"]), match)
        return list(unique.values())


def accepts_quantity(card_drop: dict[str, Any], quantity: int) -> bool:
    """A card drop with an exact quantity only takes drops of that amount (feature 090)."""
    exact = card_drop.get("exact_quantity")
    return exact is None or exact == quantity


def comes_from(card_drop: dict[str, Any], npc_name: str | None) -> bool:
    """A card drop limited to some sources only takes drops from them (feature 103): a Gold
    ring counts for the DT2 bosses card only when a DT2 boss dropped it, not from salvage.
    Names compare ignoring case and accents; "Leviathan" also matches "The Leviathan"."""
    sources = card_drop.get("only_from") or []
    if not sources:
        return True
    npc = normalize_name(npc_name)
    return bool(npc) and any(
        (source := normalize_name(name)) and (source in npc or npc in source) for name in sources
    )


class DropTrackerBingo:
    def __init__(
        self,
        drops: DropRepository,
        events: EventRepository,
        players: PlayerRepository,
        boards: BoardRepository,
        submissions: SubmissionRepository,
        scoring: ScoringService | None = None,
    ) -> None:
        self._drops = drops
        self._events = events
        self._players = players
        self._boards = boards
        self._submissions = submissions
        # Feature 111: completed tiles take no more drops.
        self._scoring = scoring

    async def relevance(self) -> DropFilter:
        """The drops worth storing (feature 094): received within the active event, from one of
        its players, and accepted by some card of its published board."""
        context = await self._context()
        if context is None:
            return keep_nothing
        event, players, cards = context
        start, end = _utc(event["start_at"]), _utc(event["end_at"])

        def keeps(drop: dict[str, Any]) -> bool:
            return (
                start <= _utc(drop["received_at"]) <= end
                and normalize_rsn(drop["player_name"]) in players
                and bool(cards.lookup(drop))
            )

        return keeps

    async def _context(
        self,
    ) -> tuple[EventDocument, dict[str, PlayerDocument], "CardIndex"] | None:
        """The active event, its approved players by RSN and its board's cards; None while no
        event is active with a published board."""
        active = await self._events.list(EventStatus.ACTIVE)
        if not active:
            return None
        event = active[0]
        event_id = str(event["_id"])
        board = await self._boards.get_by_event(event_id)
        if board is None or board["status"] != BoardStatus.PUBLISHED:
            return None
        players = {
            normalize_rsn(player["display_name"]): player
            for player in await self._players.approved_with_team(event_id)
        }
        return event, players, self._card_index(board["positions"])

    async def process(self) -> dict[str, int]:
        """Processes unseen drops for the active event; returns outcome counts."""
        context = await self._context()
        if context is None:
            return {}  # drops wait until an event is active
        event, players, cards = context
        counts: dict[str, int] = {}
        outside = await self._drops.mark_outside_window(
            event["start_at"], event["end_at"], Outcome.OUTSIDE_WINDOW, event["_id"]
        )
        if outside:
            counts[Outcome.OUTSIDE_WINDOW] = outside
        pending = await self._drops.unprocessed(BATCH_SIZE, event["start_at"], event["end_at"])
        tiles = await self._open_tiles(event) if pending else OpenTiles(set(), {})
        for drop in pending:
            outcome = await self._process(drop, event, players, cards, tiles)
            counts[outcome] = counts.get(outcome, 0) + 1
            await self._drops.mark(drop["drop_id"], outcome, event["_id"])
        return counts

    async def _open_tiles(self, event: EventDocument) -> OpenTiles:
        completed = (
            await self._scoring.completed_tiles(str(event["_id"])) if self._scoring else set()
        )
        return OpenTiles(completed, await self._submissions.preverifications_sent(event["_id"]))

    async def _process(
        self,
        drop: dict[str, Any],
        event: EventDocument,
        players: dict[str, PlayerDocument],
        cards: "CardIndex",
        tiles: OpenTiles,
    ) -> str:
        received = _utc(drop["received_at"])
        if not _utc(event["start_at"]) <= received <= _utc(event["end_at"]):
            return Outcome.OUTSIDE_WINDOW
        player = players.get(normalize_rsn(drop["player_name"]))
        if player is None:
            return Outcome.NOT_IN_EVENT
        joined = player.get("team_assigned_at")
        if joined is not None and received < _utc(joined):
            return Outcome.BEFORE_TEAM
        found = cards.lookup(drop)
        if not found:
            return Outcome.NO_CARD
        refusals = [tiles.refusal(match, player, received) for match in found]
        open_matches = [
            match for match, refusal in zip(found, refusals, strict=True) if not refusal
        ]
        if not open_matches:
            return next(refusal for refusal in refusals if refusal)
        matches = self._choose(open_matches, drop)
        created = confirmed = 0
        for group in self._groups(matches):
            if await self._confirm_any(drop, player, group, received):
                confirmed += 1
                continue
            others = [item.slot["card"]["name"] for item in matches if item not in group]
            document = self._submission(drop, event, player, group, others, received)
            created += int(await self._submissions.insert(document))
        if created:
            return Outcome.CREATED
        return Outcome.CONFIRMED_MANUAL if confirmed else Outcome.ALREADY_IMPORTED

    @staticmethod
    def _groups(matches: list[CardMatch]) -> list[list[CardMatch]]:
        """Feature 110: a drop counts on one main-board tile only, so the main-board matches
        become one submission and the reviewer picks the tile. Each bonus-row tile (the pet card,
        for one) counts the drop on its own, as before."""
        main = [match for match in matches if not match.slot.get("bonus")]
        bonus = [[match] for match in matches if match.slot.get("bonus")]
        return [main, *bonus] if main else bonus

    async def _confirm_any(
        self,
        drop: dict[str, Any],
        player: PlayerDocument,
        group: list[CardMatch],
        received: datetime,
    ) -> bool:
        """The player already chose the tile by sending the drop there by hand (102, 110)."""
        for match in group:
            if await self._confirm_manual(drop, player, match, received):
                return True
        return False

    async def _confirm_manual(
        self,
        drop: dict[str, Any],
        player: PlayerDocument,
        match: CardMatch,
        received: datetime,
    ) -> bool:
        """Feature 102: the player already sent this drop by hand after getting it, so the
        DropTracker drop confirms that submission instead of queuing a duplicate. With several
        candidates, the one sent closest to the drop (105). One drop confirms one submission,
        however many items it gave (108)."""
        candidates = await self._submissions.unconfirmed_manual_drops(
            player["_id"],
            match.slot["position"],
            match.drop["key"],
            received - CLOCK_TOLERANCE,
            received + MANUAL_CONFIRM_WINDOW,
        )
        nearest = sorted(candidates, key=lambda item: abs(_utc(item["submitted_at"]) - received))
        for candidate in nearest:
            if await self._submissions.confirm_with_droptracker(
                candidate["_id"], int(drop["drop_id"]), received, drop.get("image_url")
            ):
                return True
        return False

    @staticmethod
    def _card_index(positions: list[dict[str, Any]]) -> "CardIndex":
        return CardIndex(positions)

    @staticmethod
    def _choose(matches: list[CardMatch], drop: dict[str, Any]) -> list[CardMatch]:
        """Several cards: the one named like the drop's NPC wins; otherwise all of them."""
        if len(matches) <= 1:
            return matches
        npc = normalize_name(drop.get("npc_name"))
        named = [
            match
            for match in matches
            if npc
            and (
                normalize_name(match.slot["card"]["name"]) in npc
                or npc in normalize_name(match.slot["card"]["name"])
            )
        ]
        return named if len(named) == 1 else matches

    @staticmethod
    def _submission(
        drop: dict[str, Any],
        event: EventDocument,
        player: PlayerDocument,
        group: list[CardMatch],
        others: list[str],
        received: datetime,
    ) -> SubmissionDocument:
        # Queued on the first tile in board order; the reviewer may pick another one (110).
        match = group[0]
        card = match.slot["card"]
        note = (
            f"Automatic · {drop.get('npc_name') or '?'} · x{drop.get('quantity') or 1}"
            f" · {received:%Y-%m-%d %H:%M} UTC"
        )
        if others:
            note += f" · Also matches: {', '.join(others)}"
        team_id = player["team_id"]
        assert team_id is not None
        document: SubmissionDocument = {
            "_id": ObjectId(),
            "event_id": event["_id"],
            "team_id": team_id,
            "player_id": player["_id"],
            "user_id": player["user_id"],
            "kind": SubmissionKind.DROP,
            "status": SubmissionStatus.PENDING,
            "position": match.slot["position"],
            "row": match.slot["row"],
            "column": match.slot["column"],
            "card_id": card["card_id"],
            "card_revision": card["card_revision"],
            "card_name": card["name"],
            "requires_preverification": bool(card.get("requires_preverification", False)),
            "drop_key": match.drop["key"],
            "drop_name": match.drop["name"],
            "progress_weight": float(match.drop["progress_weight"]),
            "quantity": SUBMISSION_QUANTITY,
            "note": note,
            "screenshot_key": "",
            "screenshot_type": SCREENSHOT_TYPE,
            "screenshot_url": drop.get("image_url"),
            "source": SubmissionSource.DROPTRACKER,
            "droptracker_drop_id": int(drop["drop_id"]),
            # Queued at the DropTracker time, so the review shows when it happened.
            "submitted_at": received,
        }
        if len(group) > 1:
            document["tile_options"] = [
                {"position": item.slot["position"], "drop_key": item.drop["key"]} for item in group
            ]
        return document
