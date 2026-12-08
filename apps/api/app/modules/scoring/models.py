from datetime import datetime
from typing import NotRequired, TypedDict

from bson import ObjectId


class ProgressAdjustmentDocument(TypedDict):
    """Progress an admin added to a team's tile by hand (feature 114), e.g. raid completions
    checked outside the site. Scoring counts it like an accepted drop until it is removed."""

    _id: ObjectId
    event_id: ObjectId
    team_id: ObjectId
    position: int
    progress: float
    # The player it's credited to, for individual contribution; None credits nobody.
    player_id: ObjectId | None
    reason: str
    created_by: str
    created_by_name: str
    created_at: datetime
    removed_at: NotRequired[datetime]
    removed_by: NotRequired[str]
