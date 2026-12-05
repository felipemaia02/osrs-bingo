from datetime import datetime
from typing import Any, TypedDict

from bson import ObjectId

from app.modules.boards.schemas import BoardStatus, BonusScoring


class BoardDocument(TypedDict, total=False):
    _id: ObjectId
    event_id: ObjectId
    status: BoardStatus
    revision: int
    size: int  # legacy square boards (before feature 089)
    rows: int
    columns: int
    row_bonus: int | None
    column_bonus: int | None
    bonus_slots: int
    bonus_scoring: BonusScoring
    bonus_cap: int
    positions: list[dict[str, Any]]
    created_by: str
    updated_by: str
    created_at: datetime
    updated_at: datetime
    published_by: str
    published_at: datetime
