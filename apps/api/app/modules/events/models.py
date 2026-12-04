from datetime import datetime
from typing import Any, NotRequired, TypedDict

from bson import ObjectId

from app.modules.events.schemas import EventStatus


class EventDocument(TypedDict):
    _id: ObjectId
    name: str
    description: str | None
    start_at: datetime
    end_at: datetime
    status: EventStatus
    created_at: datetime
    updated_at: datetime
    active_slot: NotRequired[int]
    rules_text: NotRequired[str | None]
    # Players may request to join while the event is active (feature 037); superseded by
    # registration_open (085) and kept as the fallback for active events.
    late_join: NotRequired[bool]
    # Admin open/close switch for new registrations (feature 085); unset uses the default.
    registration_open: NotRequired[bool]
    # Clarifications added while the event is active (feature 036).
    rules_addenda: NotRequired[list[dict[str, Any]]]
    buy_in: NotRequired[str | None]
    # Set when an admin finishes the event (feature 071).
    finished_at: NotRequired[datetime]


def finished_at(event: EventDocument) -> datetime | None:
    """When a finished event ended; events finished before feature 071 use updated_at."""
    if event["status"] != EventStatus.FINISHED:
        return None
    return event.get("finished_at") or event["updated_at"]


def registration_open(event: EventDocument) -> bool:
    """Whether players can request to join (feature 085).

    An explicit admin choice wins; otherwise drafts are open and active events follow
    the late-join switch from feature 037 (off by default).
    """
    if event["status"] == EventStatus.FINISHED:
        return False
    stored = event.get("registration_open")
    if stored is not None:
        return stored
    return event["status"] == EventStatus.DRAFT or bool(event.get("late_join"))
