"""Likely duplicate submissions (feature 035): flagged for reviewers, never skipped."""

from collections.abc import Iterable, Mapping
from datetime import UTC, datetime, timedelta
from typing import Any

from bson import ObjectId

from app.modules.submissions.schemas import DuplicateReason, SubmissionKind, SubmissionSource

# Same player, item and tile sent this close together probably show the same drop (106).
DUPLICATE_WINDOW = timedelta(minutes=30)
# A manual submission this close to a DropTracker one asks the player first (099).
AUTOMATIC_TWIN_WINDOW = timedelta(hours=1)


def _utc(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def droptracker_id(document: Mapping[str, Any]) -> int | None:
    """The DropTracker drop a submission came from, or that confirmed it (102)."""
    drop_id = document.get("droptracker_drop_id", document.get("droptracker_confirms"))
    return None if drop_id is None else int(drop_id)


def _both_from_droptracker(one: Mapping[str, Any], other: Mapping[str, Any]) -> bool:
    """DropTracker saw both: different IDs are two real drops, e.g. four salvages opened in a
    row (103); the same ID is one drop counted on several tiles (104), reviewed there."""
    return droptracker_id(one) is not None and droptracker_id(other) is not None


def slots(document: Mapping[str, Any]) -> set[tuple[int, str | None]]:
    """The tiles (and the item on each) a submission may count on: its own, or every tile a
    DropTracker drop fits while the reviewer hasn't picked one (feature 110)."""
    options = document.get("tile_options") or []
    return {(document["position"], document["drop_key"])} | {
        (option["position"], option["drop_key"]) for option in options
    }


def tiles(document: Mapping[str, Any]) -> set[int]:
    return {position for position, _ in slots(document)}


def _on_one_tile(one: Mapping[str, Any], other: Mapping[str, Any]) -> bool:
    return bool(tiles(one) & tiles(other))


def _sent_close(one: Mapping[str, Any], other: Mapping[str, Any]) -> bool:
    return abs(_utc(one["submitted_at"]) - _utc(other["submitted_at"])) <= DUPLICATE_WINDOW


def _close_on_one_tile(one: Mapping[str, Any], other: Mapping[str, Any]) -> bool:
    """Same tile, sent within the duplicate window. Further apart, the player may simply have
    got the item again: the reviewer judges the screenshot (feature 106)."""
    return _on_one_tile(one, other) and _sent_close(one, other)


def _reused_on_one_tile(one: Mapping[str, Any], other: Mapping[str, Any]) -> bool:
    """The same image on the same tile, sent further apart: maybe the same drop sent again,
    maybe the player reused an old screenshot. Worth a look, not a duplicate warning (106)."""
    return _on_one_tile(one, other) and _same_file(one, other)


def _same_drop(one: Mapping[str, Any], other: Mapping[str, Any]) -> bool:
    if _both_from_droptracker(one, other):
        return False
    return (
        one["player_id"] == other["player_id"]
        and bool(slots(one) & slots(other))
        and _sent_close(one, other)
    )


def screenshot_digests(document: Mapping[str, Any]) -> set[str]:
    """Hashes of every stored image of a submission (feature 093: there can be several)."""
    digests = {file["sha256"] for file in document.get("more_screenshots", [])}
    if document.get("screenshot_sha256"):
        digests.add(document["screenshot_sha256"])
    return digests


def _same_file(one: Mapping[str, Any], other: Mapping[str, Any]) -> bool:
    return bool(screenshot_digests(one) & screenshot_digests(other))


def possible_duplicates(
    documents: Iterable[Mapping[str, Any]], candidates: Iterable[Mapping[str, Any]]
) -> dict[ObjectId, dict[str, DuplicateReason]]:
    """For each drop submission, the pending/accepted candidates on the same tile that look like
    it, by ID, with why (099, 106): within 30 minutes an identical screenshot file (almost surely
    the same drop) or the same player and item (maybe two real drops); further apart the same
    image only asks the reviewer to look closely."""
    pool = list(candidates)
    found: dict[ObjectId, dict[str, DuplicateReason]] = {}
    for document in documents:
        if document["kind"] != SubmissionKind.DROP:
            continue
        matches: dict[str, DuplicateReason] = {}
        for other in pool:
            if other["_id"] == document["_id"]:
                continue
            # One image can prove a drop on several tiles (a pet: pet card and boss card, 104).
            if _same_file(document, other) and _close_on_one_tile(document, other):
                matches[str(other["_id"])] = DuplicateReason.SAME_SCREENSHOT
            elif _same_drop(document, other):
                matches[str(other["_id"])] = DuplicateReason.SAME_ITEM
            elif _reused_on_one_tile(document, other):
                matches[str(other["_id"])] = DuplicateReason.SCREENSHOT_SENT_BEFORE
        if matches:
            found[document["_id"]] = matches
    return found


def automatic_twin[Candidate: Mapping[str, Any]](
    player_id: ObjectId,
    position: int,
    drop_key: str,
    at: datetime,
    candidates: Iterable[Candidate],
) -> Candidate | None:
    """The DropTracker submission a manual one would repeat (feature 099): same player, item
    and tile within the duplicate window. The newest one when there are several."""
    twins = [
        other
        for other in candidates
        if other.get("source") == SubmissionSource.DROPTRACKER
        and other["player_id"] == player_id
        and (position, drop_key) in slots(other)
        and abs(_utc(other["submitted_at"]) - _utc(at)) <= AUTOMATIC_TWIN_WINDOW
    ]
    return max(twins, key=lambda other: _utc(other["submitted_at"]), default=None)
