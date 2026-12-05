"""Board shape (feature 089): rows x columns, positions numbered row by row.

Pure helpers shared by the board builder and scoring. Boards saved before 089 only have a
square `size`; boards saved before sizes existed (014) are 6x6."""

from collections.abc import Mapping
from dataclasses import dataclass

MIN_BOARD_SIDE = 3
MAX_BOARD_SIDE = 10
DEFAULT_BOARD_SIDE = 6


@dataclass(frozen=True)
class BoardShape:
    rows: int
    columns: int

    @property
    def grid_count(self) -> int:
        return self.rows * self.columns


DEFAULT_SHAPE = BoardShape(DEFAULT_BOARD_SIDE, DEFAULT_BOARD_SIDE)


def board_shape(document: Mapping[str, object] | None) -> BoardShape:
    if document is None:
        return DEFAULT_SHAPE
    legacy_size = _side(document, "size") or DEFAULT_BOARD_SIDE
    return BoardShape(
        rows=_side(document, "rows") or legacy_size,
        columns=_side(document, "columns") or legacy_size,
    )


def _side(document: Mapping[str, object], key: str) -> int | None:
    value = document.get(key)
    return value if isinstance(value, int) else None


def grid_place(position: int, shape: BoardShape) -> tuple[int, int, bool]:
    """(row, column, bonus): positions after the grid form the bonus row (row `rows` + 1)."""
    if position > shape.grid_count:
        return shape.rows + 1, position - shape.grid_count, True
    return (position - 1) // shape.columns + 1, (position - 1) % shape.columns + 1, False
