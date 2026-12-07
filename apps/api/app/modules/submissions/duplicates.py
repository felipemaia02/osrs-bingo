"""Likely duplicate submissions (feature 035): flagged for reviewers, never skipped."""

from collections.abc import Iterable, Mapping
from datetime import UTC, datetime, timedelta
from typing import Any

from bson import ObjectId

from app.modules.submissions.schemas import DuplicateReason, SubmissionKind, SubmissionSource

# Same player, item and tile sent this close together probably show the same drop.
DUPLICATE_WINDOW = timedelta(hours=1)


def _utc(moment: datetime) -> datetime:
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def droptracker_id(document: Mapping[str, Any]) -> int | None:
    """The DropTracker drop a submission came from, or that confirmed it (102, 105)."""
    drop_id = document.get("droptracker_drop_id", document.get("droptracker_confirms"))
    return None if drop_id is None else int(drop_id)


def _both_from_droptracker(one: Mapping[str, Any], other: Mapping[str, Any]) -> bool:
    """DropTracker saw both: different IDs are two real drops, e.g. four salvages opened in a
    row (103); the same ID on one tile is one drop of several items, each counted (105)."""
    return droptracker_id(one) is not None and droptracker_id(other) is not None


def _same_drop(one: Mapping[str, Any], other: Mapping[str, Any]) -> bool:
    if _both_from_droptracker(one, other):
        return False
    return (
        one["player_id"] == other["player_id"]
        and one["position"] == other["position"]
        and one["drop_key"] == other["drop_key"]
        and abs(_utc(one["submitted_at"]) - _utc(other["submitted_at"])) <= DUPLICATE_WINDOW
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
    """For each drop submission, the pending/accepted candidates that look like it, by ID, with
    why (feature 099): an exactly identical screenshot file (almost surely the same drop), or
    the same player, item and tile within an hour (maybe two real drops)."""
    pool = list(candidates)
    found: dict[ObjectId, dict[str, DuplicateReason]] = {}
    for document in documents:
        if document["kind"] != SubmissionKind.DROP:
            continue
        matches: dict[str, DuplicateReason] = {}
        for other in pool:
            if other["_id"] == document["_id"]:
                continue
            if _same_file(document, other):
                matches[str(other["_id"])] = DuplicateReason.SAME_SCREENSHOT
            elif _same_drop(document, other):
                matches[str(other["_id"])] = DuplicateReason.SAME_ITEM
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
        and other["position"] == position
        and other["drop_key"] == drop_key
        and abs(_utc(other["submitted_at"]) - _utc(at)) <= DUPLICATE_WINDOW
    ]
    return max(twins, key=lambda other: _utc(other["submitted_at"]), default=None)
