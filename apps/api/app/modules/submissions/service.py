import hashlib
import re
from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Any, cast

from bson import ObjectId

from app.core.config import Settings
from app.core.exceptions import AppException, NotFoundError
from app.core.storage import ScreenshotStorage
from app.modules.auth.schemas import CurrentUser
from app.modules.boards.repository import BoardRepository
from app.modules.boards.schemas import BoardStatus
from app.modules.events.models import EventDocument
from app.modules.events.repository import EventRepository
from app.modules.events.schemas import EventStatus
from app.modules.players.models import PlayerDocument
from app.modules.players.repository import PlayerRepository
from app.modules.players.schemas import ParticipantRole, RegistrationStatus
from app.modules.scoring.adjustment_repository import AdjustmentRepository
from app.modules.scoring.service import ScoringService
from app.modules.submissions.duplicates import (
    automatic_twin,
    droptracker_id,
    possible_duplicates,
    screenshot_digests,
    tiles,
)
from app.modules.submissions.images import EXTENSIONS, validate_screenshot, validate_screenshots
from app.modules.submissions.item_match import match_item
from app.modules.submissions.models import ScreenshotFile, SubmissionDocument
from app.modules.submissions.repository import (
    NOT_ON_HOLD,
    ON_HOLD,
    OpenPreverificationExists,
    SubmissionRepository,
    preverification_gate,
)
from app.modules.submissions.schemas import (
    DuplicateReason,
    DuplicateRef,
    OtherTileRef,
    OwnSubmissionsResponse,
    ProofChecklist,
    ReviewCounts,
    ReviewItem,
    ReviewQueueQuery,
    ReviewQueueResponse,
    SubmissionAccept,
    SubmissionCounts,
    SubmissionHold,
    SubmissionKind,
    SubmissionReject,
    SubmissionResponse,
    SubmissionSource,
    SubmissionStatus,
    TileHistoryItem,
    TileHistoryResponse,
    TileOptionRef,
)
from app.modules.teams.repository import TeamRepository

SUBMISSION_QUANTITY = 1

EVENT_NOT_ACTIVE = "Submissions are only open while the event is active"
NOT_ELIGIBLE = "Only approved players with a team can submit"
POSITION_NOT_FOUND = "Board position not found"
DROP_NOT_ACCEPTED = "This item is not accepted by this card"
DROP_REQUIRED = "Choose the item you got"
PREVERIFICATION_REQUIRED = "Send this card's pre-verification first"
PREVERIFICATION_NOT_NEEDED = "This card doesn't require pre-verification"
PREVERIFICATION_EXISTS = "A pre-verification for this card is already pending or accepted"
PREVERIFICATION_NOT_ACCEPTED = "Accept this player's pre-verification for the card first"
REVIEW_ACCESS_REQUIRED = "Administrator or reviewer access required"
# Captains don't review (092); only reviewers, besides admins.
REVIEW_ROLES = {ParticipantRole.REVIEWER}
ALREADY_REVIEWED = "Submission already reviewed"
OWN_SUBMISSION_REVIEW = "This is your own submission — another admin reviews it"
REVIEW_CLOSED = "Submissions can only be reviewed for active or finished events"
NOT_ACCEPTED = "Only accepted submissions can be reverted"
DROP_REMOVED = "This item is no longer on this card"
NOT_A_TILE_OPTION = "This drop can't count on that tile"
TILE_COMPLETE = "Your team already completed this tile"
REVERT_CLOSED = "Accepted submissions can only be reverted while the event is active"
PREVERIFICATION_TAKEN = (
    "The player already has another pending or accepted pre-verification for this card"
)
NOT_REJECTED = "Only rejected submissions can be accepted again"
REVERT_REJECTION_CLOSED = (
    "Rejected submissions can only be accepted again while the event is active"
)
NOTE_REQUIRED_WITHOUT_DROP_MESSAGE = "Explain in the note why there's no drop message"
PROOF_ONLY_FOR_DROPS = "Only drops answer the screenshot questions"
ALREADY_ON_HOLD = "This submission is already on hold"
NOT_ON_HOLD_MESSAGE = "This submission isn't on hold"
NOT_DECIDED = "Only accepted or rejected submissions can be put back on hold"
HOLD_CLOSED = "Decided submissions can only be put back on hold while the event is active"
AUTOMATIC_DROP_EXISTS = "DropTracker already sent this drop"
SCREENSHOT_NOT_NEEDED = "This submission already has a screenshot"
ITEM_NOT_ON_BOARD = "Item is not on the board"
ITEM_NOT_ON_TILE = "Item is not accepted by that tile"
ITEM_ON_SEVERAL_TILES = "Item is on several tiles: resend with one of the positions"
# Leading hex digits of the file hash in its storage key: one key per file (057).
SCREENSHOT_KEY_DIGEST_LENGTH = 16

REVIEWABLE_EVENT_STATUSES = {EventStatus.ACTIVE, EventStatus.FINISHED}
OPEN_PREVERIFICATION = {SubmissionStatus.PENDING, SubmissionStatus.ACCEPTED}


def all_of(filters: list[dict[str, Any]]) -> dict[str, Any] | None:
    if len(filters) > 1:
        return {"$and": filters}
    return filters[0] if filters else None


class SubmissionService:
    def __init__(
        self,
        submissions: SubmissionRepository,
        events: EventRepository,
        players: PlayerRepository,
        teams: TeamRepository,
        boards: BoardRepository,
        storage: ScreenshotStorage,
        settings: Settings,
        adjustments: AdjustmentRepository | None = None,
    ) -> None:
        self._adjustments = adjustments
        self._submissions = submissions
        self._events = events
        self._players = players
        self._teams = teams
        self._boards = boards
        self._storage = storage
        self._settings = settings

    async def submit(
        self,
        event_id: str,
        user: CurrentUser,
        kind: SubmissionKind,
        position: int,
        drop_key: str | None,
        note: str | None,
        screenshots: list[bytes],
        bot_key_name: str | None = None,
        new_drop_confirmed: bool = False,
        proof: ProofChecklist | None = None,
    ) -> SubmissionResponse:
        self._require_proof_fits(kind, proof, note)
        event = await self._require_event(event_id)
        if event["status"] != EventStatus.ACTIVE:
            raise AppException(409, EVENT_NOT_ACTIVE)
        player = await self._players.get_for_user(event_id, user.id)
        if (
            player is None
            or player.get("status") != RegistrationStatus.APPROVED
            or player.get("team_id") is None
        ):
            raise AppException(403, NOT_ELIGIBLE)
        slot = await self._board_position(event_id, position)
        card: dict[str, Any] = slot["card"]
        requires = bool(card.get("requires_preverification", False))
        drop = self._choose_drop(card, kind, drop_key, requires)
        # Feature 111: a completed tile takes nothing more.
        if (str(player["team_id"]), position) in await self._scoring().completed_tiles(event_id):
            raise AppException(409, TILE_COMPLETE)

        gate_status = None
        if requires:
            statuses = await self._submissions.preverification_statuses(
                event["_id"], {(player["_id"], position)}
            )
            gate_status = statuses.get((player["_id"], position))
        if kind == SubmissionKind.DROP and requires and gate_status not in OPEN_PREVERIFICATION:
            raise AppException(409, PREVERIFICATION_REQUIRED)
        if kind == SubmissionKind.PREVERIFICATION and gate_status in OPEN_PREVERIFICATION:
            raise AppException(409, PREVERIFICATION_EXISTS)

        if kind == SubmissionKind.DROP and bot_key_name is None and not new_drop_confirmed:
            await self._require_no_automatic_twin(event["_id"], player["_id"], position, drop)

        content_types = validate_screenshots(
            screenshots,
            self._settings.max_screenshot_bytes,
            self._settings.max_screenshots_per_submission,
            self._settings.max_submission_upload_bytes,
        )
        submission_id = ObjectId()
        files = await self._store_screenshots(event_id, submission_id, screenshots, content_types)

        team_id = player["team_id"]
        assert team_id is not None
        document: SubmissionDocument = {
            "_id": submission_id,
            "event_id": event["_id"],
            "team_id": team_id,
            "player_id": player["_id"],
            "user_id": ObjectId(user.id),
            "kind": kind,
            "status": SubmissionStatus.PENDING,
            "position": position,
            "row": slot["row"],
            "column": slot["column"],
            "card_id": card["card_id"],
            "card_revision": card["card_revision"],
            "card_name": card["name"],
            "requires_preverification": requires,
            "drop_key": drop["key"] if drop else None,
            "drop_name": drop["name"] if drop else None,
            "progress_weight": float(drop["progress_weight"]) if drop else None,
            "quantity": SUBMISSION_QUANTITY,
            "note": self._clean_note(note),
            "screenshot_key": files[0]["key"],
            "screenshot_type": files[0]["type"],
            "screenshot_sha256": files[0]["sha256"],
            "submitted_at": datetime.now(UTC),
        }
        if len(files) > 1:
            document["more_screenshots"] = files[1:]
        if proof is not None:
            document["proof_checklist"] = proof.model_dump(mode="json")
        if bot_key_name is not None:
            document["source"] = SubmissionSource.BOT
            document["bot_key_name"] = bot_key_name
        if kind == SubmissionKind.PREVERIFICATION:
            document["preverification_note"] = card.get("rule_note")
            document["preverification_gate"] = preverification_gate(
                event["_id"], player["_id"], position
            )
        if not await self._submissions.insert(document):
            raise AppException(409, PREVERIFICATION_EXISTS)
        return self._response(document)

    def _require_proof_fits(
        self, kind: SubmissionKind, proof: ProofChecklist | None, note: str | None
    ) -> None:
        """Feature 120: the screenshot answers belong to drops; without a drop message the
        player explains why in the note."""
        if proof is None:
            return
        if kind != SubmissionKind.DROP:
            raise AppException(422, PROOF_ONLY_FOR_DROPS)
        if proof.without_drop_message and not self._clean_note(note):
            raise AppException(422, NOTE_REQUIRED_WITHOUT_DROP_MESSAGE)

    async def _store_screenshots(
        self,
        event_id: str,
        submission_id: ObjectId,
        screenshots: list[bytes],
        content_types: list[str],
    ) -> list[ScreenshotFile]:
        """Stores the images in the order sent; the first keeps the single-image key."""
        files: list[ScreenshotFile] = []
        for index, (data, content_type) in enumerate(zip(screenshots, content_types, strict=True)):
            suffix = f"-{index + 1}" if index else ""
            key = (
                f"events/{event_id}/submissions/{submission_id}{suffix}.{EXTENSIONS[content_type]}"
            )
            await self._storage.put(key, data, content_type)
            files.append(
                {"key": key, "type": content_type, "sha256": hashlib.sha256(data).hexdigest()}
            )
        return files

    async def submit_item(
        self,
        event_id: str,
        user: CurrentUser,
        item: str,
        position: int | None,
        note: str | None,
        screenshot: bytes,
        bot_key_name: str,
    ) -> SubmissionResponse:
        """Bot submissions (feature 072): the API finds the tile that accepts the item, then
        applies every rule of a site submission."""
        board = await self._boards.get_by_event(event_id)
        if board is None or board["status"] != BoardStatus.PUBLISHED:
            raise AppException(404, POSITION_NOT_FOUND)
        matches = match_item(board["positions"], item)
        if not matches:
            raise AppException(422, ITEM_NOT_ON_BOARD)
        if position is not None:
            matches = [match for match in matches if match.position == position]
            if not matches:
                raise AppException(422, ITEM_NOT_ON_TILE)
        if len(matches) > 1:
            raise AppException(
                409,
                ITEM_ON_SEVERAL_TILES,
                extra={
                    "candidates": [
                        {
                            "position": match.position,
                            "card_name": match.card_name,
                            "drop_name": match.drop_name,
                        }
                        for match in matches
                    ]
                },
            )
        match = matches[0]
        return await self.submit(
            event_id,
            user,
            SubmissionKind.DROP,
            match.position,
            match.drop_key,
            note,
            [screenshot],
            bot_key_name,
        )

    async def own(self, event_id: str, user: CurrentUser) -> OwnSubmissionsResponse:
        event = await self._require_event(event_id)
        documents = await self._submissions.list_for_user(event["_id"], ObjectId(user.id))
        counts = SubmissionCounts(all=len(documents))
        for document in documents:
            setattr(counts, document["status"], getattr(counts, document["status"]) + 1)
        return OwnSubmissionsResponse(
            items=[self._response(document) for document in documents], counts=counts
        )

    async def queue(
        self, event_id: str, query: ReviewQueueQuery, reviewer: CurrentUser
    ) -> ReviewQueueResponse:
        event = await self._require_event(event_id)
        own_team = await self._review_scope(event_id, reviewer)
        filters = [
            item
            for item in (
                await self._search_filter(event_id, query.q),
                {"team_id": {"$ne": own_team}} if own_team is not None else None,
                # Pending and On hold are separate tabs (feature 119).
                (ON_HOLD if query.held else NOT_ON_HOLD)
                if query.status == SubmissionStatus.PENDING
                else None,
            )
            if item
        ]
        documents, total = await self._submissions.page(
            event["_id"],
            query.status,
            query.kind,
            query.offset,
            query.limit,
            # Accepted ones are browsed to revert mistakes: latest first (feature 035).
            newest_first=query.status != SubmissionStatus.PENDING,
            extra=all_of(filters),
        )
        candidates = await self._submissions.open_drops(
            event["_id"],
            {document["player_id"] for document in documents},
            {position for document in documents for position in tiles(document)},
            {digest for document in documents for digest in screenshot_digests(document)},
        )
        duplicates = possible_duplicates(documents, candidates)
        by_id = {str(other["_id"]): other for other in candidates}
        siblings = await self._submissions.by_droptracker_drops(
            event["_id"],
            {
                drop_id
                for document in documents
                if (drop_id := droptracker_id(document)) is not None
            },
        )
        board = await self._boards.get_by_event(event_id)
        slots_by_position = {slot["position"]: slot for slot in (board or {}).get("positions", [])}
        card_drops = {
            (slot["position"], drop["key"]): float(drop["progress_weight"])
            for slot in slots_by_position.values()
            for drop in slot["card"].get("drops", [])
        }
        players = await self._players.get_many(
            [item["player_id"] for item in [*documents, *candidates]]
        )
        teams = {team["_id"]: team for team in await self._teams.list(event_id)}
        gated = {
            (document["player_id"], document["position"])
            for document in documents
            if document["kind"] == SubmissionKind.DROP and document["requires_preverification"]
        } | {
            (document["player_id"], option["position"])
            for document in documents
            for option in document.get("tile_options") or []
        }
        gates = await self._submissions.preverification_statuses(event["_id"], gated)
        pending = await self._submissions.pending_counts(
            event["_id"], exclude_team=own_team, held=False
        )
        held = await self._submissions.pending_counts(
            event["_id"], exclude_team=own_team, held=True
        )
        items = []
        for document in documents:
            player = players.get(document["player_id"])
            team = teams.get(document["team_id"])
            gate = (
                gates.get((document["player_id"], document["position"]))
                if document["kind"] == SubmissionKind.DROP
                else None
            )
            response = self._response(document)
            removed = (
                document["kind"] == SubmissionKind.DROP
                and (document["position"], document["drop_key"]) not in card_drops
            )
            if not removed and document["kind"] == SubmissionKind.DROP:
                # The card may have been fixed during the event (036): show today's weight.
                response.progress_weight = card_drops[(document["position"], document["drop_key"])]
            items.append(
                ReviewItem(
                    **response.model_dump(),
                    drop_removed=removed,
                    player_id=str(document["player_id"]),
                    player_name=player["display_name"] if player else "—",
                    team_id=str(document["team_id"]),
                    team_name=team["name"] if team else None,
                    team_color=team.get("color") if team else None,
                    requires_preverification=document["requires_preverification"],
                    preverification_status=SubmissionStatus(gate) if gate else None,
                    within_event=self._within_event(event, document["submitted_at"]),
                    own_submission=self._is_own(document, reviewer),
                    duplicates=[
                        self._duplicate_ref(by_id[other_id], reason, players)
                        for other_id, reason in duplicates.get(document["_id"], {}).items()
                    ],
                    also_on=self._other_tiles(document, siblings),
                    tile_options=self._tile_options(document, slots_by_position, gates),
                )
            )
        return ReviewQueueResponse(
            items=items,
            total=total,
            offset=query.offset,
            limit=query.limit,
            counts=ReviewCounts(
                pending=sum(pending.values()),
                pending_preverification=pending.get(SubmissionKind.PREVERIFICATION, 0),
                pending_drop=pending.get(SubmissionKind.DROP, 0),
                on_hold=sum(held.values()),
            ),
        )

    async def tile_history(
        self, submission_id: str, reviewer: CurrentUser, position: int | None = None
    ) -> TileHistoryResponse:
        """What the submission's team already has on that tile (feature 035), or on another tile
        the drop fits, while the reviewer picks one (110)."""
        document = await self._visible_to_reviewer(submission_id, reviewer)
        if position is not None and position != document["position"]:
            document = cast(
                SubmissionDocument, {**document, **await self._picked_tile(document, position)}
            )
        event_id = str(document["event_id"])
        drops = await self._submissions.tile_drops(
            document["event_id"], document["team_id"], document["position"]
        )
        others = [item for item in drops if item["_id"] != document["_id"]]
        flagged = possible_duplicates([document], others).get(document["_id"], {})
        # The likely pair comes first (099); the rest stays newest first.
        others.sort(key=lambda item: str(item["_id"]) not in flagged)
        players = await self._players.get_many([item["player_id"] for item in others])
        team = await self._teams.get(event_id, str(document["team_id"]))
        progress = (
            await self._scoring().tile_progress(
                event_id, str(document["team_id"]), document["position"]
            )
        ) or (0.0, 0.0, False)
        return TileHistoryResponse(
            team_id=str(document["team_id"]),
            team_name=team["name"] if team else None,
            card_name=document["card_name"],
            progress=progress[0],
            requirement=progress[1],
            complete=progress[2],
            items=[
                TileHistoryItem(
                    id=str(item["_id"]),
                    player_name=(
                        players[item["player_id"]]["display_name"]
                        if item["player_id"] in players
                        else "—"
                    ),
                    drop_name=item["drop_name"],
                    progress_weight=item["progress_weight"],
                    status=SubmissionStatus(item["status"]),
                    source=SubmissionSource(item.get("source", SubmissionSource.MANUAL)),
                    submitted_at=item["submitted_at"],
                    has_screenshot=bool(item.get("screenshot_key") or item.get("screenshot_url")),
                    same_item=item["drop_key"] == document["drop_key"],
                    duplicate_reason=flagged.get(str(item["_id"])),
                    droptracker_confirmed_at=item.get("droptracker_received_at"),
                )
                for item in others
            ],
        )

    async def revert(
        self, submission_id: str, payload: SubmissionReject, admin: CurrentUser
    ) -> SubmissionResponse:
        """Undoes an acceptance (feature 035): the submission becomes rejected with a reason."""
        document = await self._submissions.get(submission_id)
        if document is None:
            raise NotFoundError("Submission")
        if document["status"] != SubmissionStatus.ACCEPTED:
            raise AppException(409, NOT_ACCEPTED)
        event = await self._events.get(str(document["event_id"]))
        if event is None or event["status"] != EventStatus.ACTIVE:
            raise AppException(409, REVERT_CLOSED)
        self._require_not_own(document, admin)
        updated = await self._submissions.revert(
            document["_id"], admin.id, admin.username, payload.reason, payload.note
        )
        if updated is None:
            raise AppException(409, NOT_ACCEPTED)
        return self._response(updated)

    async def revert_rejection(self, submission_id: str, admin: CurrentUser) -> SubmissionResponse:
        """Undoes a wrong rejection (feature 097): the submission becomes accepted, after the
        same checks as accepting it."""
        document = await self._submissions.get(submission_id)
        if document is None:
            raise NotFoundError("Submission")
        if document["status"] != SubmissionStatus.REJECTED:
            raise AppException(409, NOT_REJECTED)
        event = await self._events.get(str(document["event_id"]))
        if event is None or event["status"] != EventStatus.ACTIVE:
            raise AppException(409, REVERT_REJECTION_CLOSED)
        self._require_not_own(document, admin)
        await self._require_acceptable(document)
        gate = (
            preverification_gate(document["event_id"], document["player_id"], document["position"])
            if document["kind"] == SubmissionKind.PREVERIFICATION
            else None
        )
        try:
            updated = await self._submissions.revert_rejection(
                document["_id"], admin.id, admin.username, gate
            )
        except OpenPreverificationExists as error:
            raise AppException(409, PREVERIFICATION_TAKEN) from error
        if updated is None:
            raise AppException(409, NOT_REJECTED)
        return self._response(updated)

    async def hold(
        self, submission_id: str, payload: SubmissionHold, reviewer: CurrentUser
    ) -> SubmissionResponse:
        """Puts a pending submission on hold instead of deciding it (feature 119). It stays
        pending for everything else: scores nothing, keeps its pre-verification slot."""
        document = await self._require_reviewable(submission_id, reviewer)
        if document.get("held_at"):
            raise AppException(409, ALREADY_ON_HOLD)
        updated = await self._submissions.hold(
            document["_id"], reviewer.id, reviewer.username, payload.note
        )
        if updated is None:
            raise AppException(409, ALREADY_REVIEWED)
        return self._response(updated)

    async def release(self, submission_id: str, reviewer: CurrentUser) -> SubmissionResponse:
        """A held submission back to the Pending tab (feature 119)."""
        document = await self._require_reviewable(submission_id, reviewer)
        if not document.get("held_at"):
            raise AppException(409, NOT_ON_HOLD_MESSAGE)
        updated = await self._submissions.release(document["_id"])
        if updated is None:
            raise AppException(409, ALREADY_REVIEWED)
        return self._response(updated)

    async def revert_to_hold(
        self, submission_id: str, payload: SubmissionHold, admin: CurrentUser
    ) -> SubmissionResponse:
        """An accepted or rejected submission back to pending, on hold (feature 119): the other
        branch of the reverts of 035 and 097. An accepted one stops counting."""
        document = await self._submissions.get(submission_id)
        if document is None:
            raise NotFoundError("Submission")
        decided = SubmissionStatus(document["status"])
        if decided == SubmissionStatus.PENDING:
            raise AppException(409, NOT_DECIDED)
        event = await self._events.get(str(document["event_id"]))
        if event is None or event["status"] != EventStatus.ACTIVE:
            raise AppException(409, HOLD_CLOSED)
        self._require_not_own(document, admin)
        # A rejected pre-verification gave its slot away; pending again, it takes it back.
        gate = (
            preverification_gate(document["event_id"], document["player_id"], document["position"])
            if document["kind"] == SubmissionKind.PREVERIFICATION
            and decided == SubmissionStatus.REJECTED
            else None
        )
        try:
            updated = await self._submissions.revert_to_hold(
                document["_id"], decided, admin.id, admin.username, payload.note, gate
            )
        except OpenPreverificationExists as error:
            raise AppException(409, PREVERIFICATION_TAKEN) from error
        if updated is None:
            raise AppException(409, NOT_DECIDED)
        return self._response(updated)

    async def accept(
        self,
        submission_id: str,
        reviewer: CurrentUser,
        choice: SubmissionAccept | None = None,
    ) -> SubmissionResponse:
        document = await self._require_reviewable(submission_id, reviewer)
        tile = None
        if choice and choice.position is not None and choice.position != document["position"]:
            tile = await self._picked_tile(document, choice.position)
            document = cast(SubmissionDocument, {**document, **tile})
        await self._require_acceptable(document)
        return await self._decide(document, SubmissionStatus.ACCEPTED, reviewer, tile=tile)

    async def _picked_tile(self, document: SubmissionDocument, position: int) -> dict[str, Any]:
        """The fields of the tile the reviewer picked for a drop that fit several (110)."""
        option = next(
            (item for item in document.get("tile_options") or [] if item["position"] == position),
            None,
        )
        if option is None:
            raise AppException(409, NOT_A_TILE_OPTION)
        slot = await self._board_position(str(document["event_id"]), position)
        card = slot["card"]
        drop = next((item for item in card["drops"] if item["key"] == option["drop_key"]), None)
        if drop is None:
            raise AppException(409, DROP_REMOVED)
        return {
            "position": position,
            "row": slot["row"],
            "column": slot["column"],
            "card_id": card["card_id"],
            "card_revision": card["card_revision"],
            "card_name": card["name"],
            "requires_preverification": bool(card.get("requires_preverification", False)),
            "drop_key": drop["key"],
            "drop_name": drop["name"],
            "progress_weight": float(drop["progress_weight"]),
        }

    @staticmethod
    def _tile_options(
        document: SubmissionDocument,
        slots_by_position: Mapping[int, dict[str, Any]],
        gates: Mapping[tuple[ObjectId, int], str],
    ) -> list[TileOptionRef]:
        """The tiles a DropTracker drop fits, as the reviewer picks one (110). Tiles whose card
        no longer has the item (036) are left out."""
        options = []
        for option in document.get("tile_options") or []:
            slot = slots_by_position.get(option["position"])
            card = slot["card"] if slot else {}
            drop = next(
                (item for item in card.get("drops", []) if item["key"] == option["drop_key"]),
                None,
            )
            if slot is None or drop is None:
                continue
            gate = gates.get((document["player_id"], option["position"]))
            options.append(
                TileOptionRef(
                    position=option["position"],
                    row=slot["row"],
                    column=slot["column"],
                    card_name=card["name"],
                    drop_name=drop["name"],
                    progress_weight=float(drop["progress_weight"]),
                    requires_preverification=bool(card.get("requires_preverification", False)),
                    preverification_status=SubmissionStatus(gate) if gate else None,
                )
            )
        return options if len(options) > 1 else []

    async def _require_acceptable(self, document: SubmissionDocument) -> None:
        """A drop needs its card's pre-verification accepted and its item still on the card."""
        if document["kind"] == SubmissionKind.DROP and document["requires_preverification"]:
            gates = await self._submissions.preverification_statuses(
                document["event_id"], {(document["player_id"], document["position"])}
            )
            gate = gates.get((document["player_id"], document["position"]))
            if gate != SubmissionStatus.ACCEPTED:
                raise AppException(409, PREVERIFICATION_NOT_ACCEPTED)
        if document["kind"] == SubmissionKind.DROP:
            # A square fixed during the event (036) may no longer accept this item.
            slot = await self._board_position(str(document["event_id"]), document["position"])
            if document["drop_key"] not in {drop["key"] for drop in slot["card"]["drops"]}:
                raise AppException(409, DROP_REMOVED)

    async def reject(
        self, submission_id: str, payload: SubmissionReject, reviewer: CurrentUser
    ) -> SubmissionResponse:
        document = await self._require_reviewable(submission_id, reviewer)
        return await self._decide(
            document, SubmissionStatus.REJECTED, reviewer, payload.reason, payload.note
        )

    async def screenshot(
        self, submission_id: str, user: CurrentUser, index: int = 0
    ) -> tuple[str | None, bytes | None, str]:
        """A signed URL, or the bytes to serve, plus the content type, of image `index` (093).
        Seen by its owner, admins, and reviewers of the other teams (064, 092)."""
        document = await self._submissions.get(submission_id)
        if document is None:
            raise NotFoundError("Submission")
        if str(document["user_id"]) != user.id:
            try:
                await self._visible_to_reviewer(submission_id, user)
            except AppException as error:
                raise NotFoundError("Submission") from error
        if index:
            more = document.get("more_screenshots", [])
            if index > len(more):
                raise NotFoundError("Screenshot")
            return await self._serve(more[index - 1]["key"], more[index - 1]["type"])
        # DropTracker hosts the image unless the player sent one (057); some have neither.
        if (
            document.get("source") == SubmissionSource.DROPTRACKER
            and not document["screenshot_key"]
        ):
            if not document.get("screenshot_url"):
                raise NotFoundError("Screenshot")
            return document["screenshot_url"], None, document["screenshot_type"]
        return await self._serve(document["screenshot_key"], document["screenshot_type"])

    async def _serve(self, key: str, content_type: str) -> tuple[str | None, bytes | None, str]:
        url = await self._storage.signed_url(key)
        if url is not None:
            return url, None, content_type
        return None, await self._storage.read(key), content_type

    async def attach_screenshot(
        self, submission_id: str, user: CurrentUser, screenshot: bytes
    ) -> SubmissionResponse:
        """The player's own screenshot for a pending DropTracker drop that has none (057)."""
        document = await self._submissions.get(submission_id)
        if document is None or str(document["user_id"]) != user.id:
            raise NotFoundError("Submission")
        event = await self._require_event(str(document["event_id"]))
        if event["status"] != EventStatus.ACTIVE:
            raise AppException(409, EVENT_NOT_ACTIVE)
        if document["status"] != SubmissionStatus.PENDING:
            raise AppException(409, ALREADY_REVIEWED)
        if not self._missing_screenshot(document):
            raise AppException(409, SCREENSHOT_NOT_NEEDED)
        content_type = validate_screenshot(screenshot, self._settings.max_screenshot_bytes)
        digest = hashlib.sha256(screenshot).hexdigest()
        key = (
            f"events/{document['event_id']}/submissions/"
            f"{submission_id}-{digest[:SCREENSHOT_KEY_DIGEST_LENGTH]}.{EXTENSIONS[content_type]}"
        )
        await self._storage.put(key, screenshot, content_type)
        updated = await self._submissions.attach_screenshot(
            document["_id"], key, content_type, digest
        )
        if updated is None:
            # Reviewed, or another upload won, while this one was being stored.
            raise AppException(409, ALREADY_REVIEWED)
        return self._response(updated)

    @staticmethod
    def _missing_screenshot(document: SubmissionDocument) -> bool:
        return (
            document.get("source") == SubmissionSource.DROPTRACKER
            and not document["screenshot_key"]
            and not document.get("screenshot_url")
        )

    async def _decide(
        self,
        document: SubmissionDocument,
        decision: SubmissionStatus,
        admin: CurrentUser,
        reason: str | None = None,
        note: str | None = None,
        tile: Mapping[str, Any] | None = None,
    ) -> SubmissionResponse:
        updated = await self._submissions.review(
            document["_id"], decision, admin.id, admin.username, reason, note, tile
        )
        if updated is None:
            raise AppException(409, ALREADY_REVIEWED)
        return self._response(updated)

    async def _search_filter(self, event_id: str, text: str) -> dict[str, Any] | None:
        """Player, item or card name containing the text, ignoring case."""
        cleaned = " ".join(text.split())
        if not cleaned:
            return None
        pattern = {"$regex": re.escape(cleaned), "$options": "i"}
        players = await self._players.ids_named_like(event_id, cleaned)
        return {
            "$or": [
                {"drop_name": pattern},
                {"card_name": pattern},
                {"player_id": {"$in": players}},
            ]
        }

    async def _require_no_automatic_twin(
        self, event_id: ObjectId, player_id: ObjectId, position: int, drop: dict[str, Any] | None
    ) -> None:
        """Feature 099: DropTracker may already have sent this drop. The player confirms it's
        another one (two real drops within an hour happen) or adds a screenshot to that one."""
        if drop is None:
            return
        candidates = await self._submissions.open_drops(event_id, {player_id}, {position}, set())
        twin = automatic_twin(player_id, position, drop["key"], datetime.now(UTC), candidates)
        if twin is None:
            return
        raise AppException(
            409,
            AUTOMATIC_DROP_EXISTS,
            extra={
                "automatic": {
                    "id": str(twin["_id"]),
                    "submitted_at": twin["submitted_at"].replace(tzinfo=UTC).isoformat(),
                    "status": twin["status"],
                    "screenshot_count": self._response(twin).screenshot_count,
                }
            },
        )

    @staticmethod
    def _other_tiles(
        document: SubmissionDocument, siblings: list[SubmissionDocument]
    ) -> list[OtherTileRef]:
        drop_id = droptracker_id(document)
        if drop_id is None:
            return []
        return [
            OtherTileRef(
                id=str(other["_id"]),
                position=other["position"],
                card_name=other["card_name"],
                status=SubmissionStatus(other["status"]),
            )
            for other in sorted(siblings, key=lambda item: item["position"])
            if droptracker_id(other) == drop_id and other["position"] != document["position"]
        ]

    def _duplicate_ref(
        self,
        other: SubmissionDocument,
        reason: DuplicateReason,
        players: Mapping[ObjectId, PlayerDocument],
    ) -> DuplicateRef:
        player = players.get(other["player_id"])
        return DuplicateRef(
            id=str(other["_id"]),
            reason=reason,
            player_name=player["display_name"] if player else "—",
            drop_name=other.get("drop_name"),
            status=SubmissionStatus(other["status"]),
            source=SubmissionSource(other.get("source", SubmissionSource.MANUAL)),
            submitted_at=other["submitted_at"],
            screenshot_count=self._response(other).screenshot_count,
        )

    @staticmethod
    def _is_own(document: SubmissionDocument, admin: CurrentUser) -> bool:
        """The reviewing admin sent this submission (feature 054)."""
        return str(document.get("user_id")) == admin.id

    async def _review_scope(self, event_id: str, user: CurrentUser) -> ObjectId | None:
        """Admins review every team (None). Reviewers of the event (not captains, 092) review
        only the other teams: their own team id is returned to leave it out (064, BR-001)."""
        if user.is_admin:
            return None
        player = await self._players.get_for_user(event_id, user.id)
        if (
            player is None
            or player.get("status") != RegistrationStatus.APPROVED
            or player["team_id"] is None
            or player.get("role") not in REVIEW_ROLES
        ):
            raise AppException(403, REVIEW_ACCESS_REQUIRED)
        return player["team_id"]

    async def _visible_to_reviewer(
        self, submission_id: str, user: CurrentUser
    ) -> SubmissionDocument:
        """404 for the reviewer's own team, so they can't even tell it exists."""
        document = await self._submissions.get(submission_id)
        if document is None:
            raise NotFoundError("Submission")
        own_team = await self._review_scope(str(document["event_id"]), user)
        if own_team is not None and document["team_id"] == own_team:
            raise NotFoundError("Submission")
        return document

    def _require_not_own(self, document: SubmissionDocument, admin: CurrentUser) -> None:
        # Nobody judges their own submission; teammates' ones are fine (054 revises 026).
        if self._is_own(document, admin):
            raise AppException(403, OWN_SUBMISSION_REVIEW)

    async def _require_reviewable(
        self, submission_id: str, reviewer: CurrentUser
    ) -> SubmissionDocument:
        document = await self._visible_to_reviewer(submission_id, reviewer)
        if document["status"] != SubmissionStatus.PENDING:
            raise AppException(409, ALREADY_REVIEWED)
        event = await self._events.get(str(document["event_id"]))
        if event is None or event["status"] not in REVIEWABLE_EVENT_STATUSES:
            raise AppException(409, REVIEW_CLOSED)
        self._require_not_own(document, reviewer)
        return document

    async def _require_event(self, event_id: str) -> EventDocument:
        event = await self._events.get(event_id)
        if event is None:
            raise NotFoundError("Event")
        return event

    def _scoring(self) -> ScoringService:
        return ScoringService(
            self._events,
            self._boards,
            self._teams,
            self._players,
            self._submissions,
            self._adjustments,
        )

    async def _board_position(self, event_id: str, position: int) -> dict[str, Any]:
        board = await self._boards.get_by_event(event_id)
        if board is None or board["status"] != BoardStatus.PUBLISHED:
            raise AppException(404, POSITION_NOT_FOUND)
        slot = next((item for item in board["positions"] if item["position"] == position), None)
        if slot is None:
            raise AppException(404, POSITION_NOT_FOUND)
        return slot

    @staticmethod
    def _choose_drop(
        card: dict[str, Any], kind: SubmissionKind, drop_key: str | None, requires: bool
    ) -> dict[str, Any] | None:
        if kind == SubmissionKind.PREVERIFICATION:
            if not requires:
                raise AppException(422, PREVERIFICATION_NOT_NEEDED)
            return None
        if not drop_key:
            raise AppException(422, DROP_REQUIRED)
        drop = next((item for item in card["drops"] if item["key"] == drop_key), None)
        if drop is None:
            raise AppException(422, DROP_NOT_ACCEPTED)
        return dict(drop)

    @staticmethod
    def _clean_note(note: str | None) -> str | None:
        cleaned = " ".join((note or "").split())
        return cleaned or None

    @staticmethod
    def _within_event(event: EventDocument, submitted_at: datetime) -> bool:
        start, end = event["start_at"], event["end_at"]
        moment = submitted_at if submitted_at.tzinfo else submitted_at.replace(tzinfo=UTC)
        start = start if start.tzinfo else start.replace(tzinfo=UTC)
        end = end if end.tzinfo else end.replace(tzinfo=UTC)
        return start <= moment <= end

    @staticmethod
    def _response(document: SubmissionDocument) -> SubmissionResponse:
        has_screenshot = bool(document.get("screenshot_key") or document.get("screenshot_url"))
        return SubmissionResponse(
            id=str(document["_id"]),
            event_id=str(document["event_id"]),
            kind=SubmissionKind(document["kind"]),
            status=SubmissionStatus(document["status"]),
            position=document["position"],
            row=document["row"],
            column=document["column"],
            card_id=document["card_id"],
            card_revision=document["card_revision"],
            card_name=document["card_name"],
            drop_key=document["drop_key"],
            drop_name=document["drop_name"],
            progress_weight=document["progress_weight"],
            quantity=document["quantity"],
            note=document["note"],
            preverification_note=document.get("preverification_note"),
            submitted_at=document["submitted_at"],
            reviewed_at=document.get("reviewed_at"),
            reviewer_name=document.get("reviewer_name"),
            rejection_reason=document.get("rejection_reason"),
            rejection_note=document.get("rejection_note"),
            source=SubmissionSource(document.get("source", SubmissionSource.MANUAL)),
            has_screenshot=has_screenshot,
            screenshot_count=int(has_screenshot) + len(document.get("more_screenshots", [])),
            screenshot_from_player=document.get("source") == SubmissionSource.DROPTRACKER
            and bool(document["screenshot_key"]),
            reverted_at=document.get("reverted_at"),
            droptracker_confirmed_at=document.get("droptracker_received_at"),
            droptracker_image_url=document.get("droptracker_image_url"),
            proof_checklist=(
                ProofChecklist.model_validate(document["proof_checklist"])
                if document.get("proof_checklist")
                else None
            ),
            held_at=document.get("held_at"),
            held_by_name=document.get("held_by_name"),
            hold_note=document.get("hold_note"),
        )
