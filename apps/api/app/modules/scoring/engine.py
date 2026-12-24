"""Bingo scoring rules (feature 006). Pure functions over plain inputs, exact decimals.

- Tile progress = sum of weight * quantity of the team's accepted drops on that tile.
- A tile is complete when progress >= requirement and awards its score once.
- A row is complete when all of its `columns` tiles are complete; a column when all of its `rows`
  tiles are (feature 089).
- Team total = tile points + completed rows * row bonus + completed columns * column bonus.
- Individual contribution = the progress a drop really added towards the requirement /
  requirement * tile score, drops in submission order: once the team completes the tile, later
  drops add nothing (feature 112), so a tile's contributions add up to its points.
- Per-drop bonus card (feature 087): score = requirement = the board's cap; its points are
  min(progress, cap), and each drop contributes only the points it really added under the cap.
"""

from collections import defaultdict
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field
from decimal import Decimal
from fractions import Fraction
from typing import Any

from app.modules.boards.shape import BoardShape
from app.modules.items.names import normalize_name

ZERO = Decimal(0)


def decimal(value: float | int | str | Decimal) -> Decimal:
    """Floats from storage go through their shortest repr so 0.1 stays 0.1."""
    return value if isinstance(value, Decimal) else Decimal(str(value))


@dataclass(frozen=True)
class Tile:
    position: int
    row: int
    column: int
    score: Decimal
    requirement: Decimal
    # Bonus-row card (feature 020): scores like a tile, never part of a row or column.
    bonus: bool = False
    # Feature 087: points = min(progress, score) instead of all-or-nothing.
    per_drop: bool = False


@dataclass(frozen=True)
class AcceptedDrop:
    team_id: str
    player_id: str
    position: int
    drop_key: str
    drop_name: str
    weight: Decimal
    quantity: int
    submission_id: str = ""
    # Feature 088: a copy of an accepted drop on a bonus card that collects board drops.
    shared: bool = False


@dataclass(frozen=True)
class LineBonuses:
    """None means the event has no rules (activated before feature 006): counts as 0."""

    row: int | None
    column: int | None


@dataclass
class DropCount:
    drop_key: str
    drop_name: str
    count: int = 0
    progress: Decimal = ZERO


@dataclass
class TileResult:
    tile: Tile
    progress: Decimal = ZERO
    drops: dict[str, DropCount] = field(default_factory=dict)

    @property
    def complete(self) -> bool:
        return self.progress >= self.tile.requirement

    @property
    def points(self) -> Decimal:
        if self.tile.per_drop:
            return min(self.progress, self.tile.score)
        return self.tile.score if self.complete else ZERO


@dataclass
class TeamScore:
    team_id: str
    tiles: dict[int, TileResult]
    completed_rows: list[int]
    completed_columns: list[int]
    row_points: Decimal
    column_points: Decimal

    def _results(self, bonus: bool) -> list[TileResult]:
        return [result for result in self.tiles.values() if result.tile.bonus is bonus]

    @property
    def completed_tiles(self) -> int:
        return sum(1 for result in self._results(bonus=False) if result.complete)

    @property
    def tile_points(self) -> Decimal:
        return sum((result.points for result in self._results(bonus=False)), ZERO)

    @property
    def completed_bonus(self) -> int:
        return sum(1 for result in self._results(bonus=True) if result.complete)

    @property
    def bonus_points(self) -> Decimal:
        return sum((result.points for result in self._results(bonus=True)), ZERO)

    @property
    def total(self) -> Decimal:
        return self.tile_points + self.row_points + self.column_points + self.bonus_points


def score_team(
    team_id: str,
    tiles: Sequence[Tile],
    shape: BoardShape,
    drops: Iterable[AcceptedDrop],
    bonuses: LineBonuses,
) -> TeamScore:
    results = {tile.position: TileResult(tile) for tile in tiles}
    for drop in drops:
        result = results.get(drop.position)
        if drop.team_id != team_id or result is None:
            continue
        progress = drop.weight * drop.quantity
        result.progress += progress
        count = result.drops.setdefault(drop.drop_key, DropCount(drop.drop_key, drop.drop_name))
        count.count += drop.quantity
        count.progress += progress

    def complete_lines(axis: str) -> list[int]:
        by_line: dict[int, list[bool]] = defaultdict(list)
        for result in results.values():
            if not result.tile.bonus:
                by_line[getattr(result.tile, axis)].append(result.complete)
        length = line_length(shape, axis)
        return sorted(
            line for line, flags in by_line.items() if len(flags) == length and all(flags)
        )

    rows, columns = complete_lines("row"), complete_lines("column")
    return TeamScore(
        team_id=team_id,
        tiles=results,
        completed_rows=rows,
        completed_columns=columns,
        row_points=Decimal(len(rows) * (bonuses.row or 0)),
        column_points=Decimal(len(columns) * (bonuses.column or 0)),
    )


def line_length(shape: BoardShape, axis: str) -> int:
    """Tiles in one row (the number of columns) or one column (the number of rows)."""
    return shape.columns if axis == "row" else shape.rows


CLOSEST_LINES_LIMIT = 3


@dataclass(frozen=True)
class LineProgress:
    """A row or column not yet complete and how many of its tiles are (feature 070)."""

    axis: str
    line: int
    completed: int
    total: int
    bonus: int | None


def max_total(tiles: Sequence[Tile], shape: BoardShape, bonuses: LineBonuses) -> Decimal:
    """Every tile's points plus every row and column bonus (070 FR-001)."""
    tile_points = sum((tile.score for tile in tiles), ZERO)
    line_points = shape.rows * (bonuses.row or 0) + shape.columns * (bonuses.column or 0)
    return tile_points + Decimal(line_points)


def closest_lines(
    score: TeamScore, shape: BoardShape, bonuses: LineBonuses, limit: int = CLOSEST_LINES_LIMIT
) -> list[LineProgress]:
    """Incomplete rows/columns with at least one tile done, fewest tiles missing first."""
    done: dict[tuple[str, int], int] = defaultdict(int)
    for result in score.tiles.values():
        if result.tile.bonus:
            continue
        for axis in ("row", "column"):
            done[(axis, getattr(result.tile, axis))] += int(result.complete)
    complete = {("row", line) for line in score.completed_rows} | {
        ("column", line) for line in score.completed_columns
    }
    candidates = [
        LineProgress(
            axis,
            line,
            count,
            line_length(shape, axis),
            bonuses.row if axis == "row" else bonuses.column,
        )
        for (axis, line), count in done.items()
        if count and (axis, line) not in complete
    ]
    candidates.sort(key=lambda item: (item.total - item.completed, item.axis != "row", item.line))
    return candidates[:limit]


def same_item(first: dict[str, Any], second: dict[str, Any]) -> bool:
    """Two card drops name the same item (088), as DropTracker matches them (030/033): an item
    ID in common, or the same name when both accept any version (or have no item IDs)."""
    if set(first.get("item_ids") or []) & set(second.get("item_ids") or []):
        return True
    by_name = all(
        drop.get("match_by_name", True) or not drop.get("item_ids") for drop in (first, second)
    )
    return by_name and normalize_name(first.get("name")) == normalize_name(second.get("name"))


def added_progress(tiles: Sequence[Tile], drops: Iterable[AcceptedDrop]) -> list[Fraction]:
    """The progress each drop really added, in the given (submission) order: only what the team
    still needed on its tile (feature 112; per-drop bonus cards since 087). At 8 of 10, a drop
    worth 5 adds 2, and drops after completion add nothing."""
    by_position = {tile.position: tile for tile in tiles}
    missing: dict[tuple[str, int], Fraction] = {}
    amounts = []
    for drop in drops:
        tile = by_position.get(drop.position)
        if tile is None or tile.requirement <= 0:
            amounts.append(Fraction(0))
            continue
        key = (drop.team_id, tile.position)
        still_missing = missing.get(key, Fraction(tile.requirement))
        added = min(Fraction(drop.weight) * drop.quantity, still_missing)
        missing[key] = still_missing - added
        amounts.append(added)
    return amounts


def drop_shares(tiles: Sequence[Tile], drops: Sequence[AcceptedDrop]) -> list[Fraction]:
    """Each drop's points: the part of the tile's requirement it added times the tile's score. A
    team's shares on a tile add up to that tile's points."""
    by_position = {tile.position: tile for tile in tiles if tile.requirement > 0}
    return [
        added / Fraction(tile.requirement) * Fraction(tile.score)
        if (tile := by_position.get(drop.position))
        else Fraction(0)
        for drop, added in zip(drops, added_progress(tiles, drops), strict=True)
    ]


def completed_tiles(tiles: Sequence[Tile], drops: Iterable[AcceptedDrop]) -> set[tuple[str, int]]:
    """(team, position) of every tile a team has completed (feature 111)."""
    by_position = {tile.position: tile for tile in tiles if tile.requirement > 0}
    progress: dict[tuple[str, int], Decimal] = defaultdict(Decimal)
    for drop in drops:
        if drop.position in by_position:
            progress[(drop.team_id, drop.position)] += drop.weight * drop.quantity
    return {key for key, value in progress.items() if value >= by_position[key[1]].requirement}


def contributions(tiles: Sequence[Tile], drops: Iterable[AcceptedDrop]) -> dict[str, Fraction]:
    """Exact fractions: summing per-drop shares (1/3 + 1/3 + 1/3) must give exactly 1."""
    scored = {tile.position for tile in tiles if tile.requirement > 0}
    ordered = [drop for drop in drops if drop.position in scored]
    # Manual progress credited to nobody (114) still uses up the tile, but no player gets it.
    totals: dict[str, Fraction] = defaultdict(Fraction)
    for drop, share in zip(ordered, drop_shares(tiles, ordered), strict=True):
        if drop.player_id:
            totals[drop.player_id] += share
    return dict(totals)


def competition_positions(
    totals: Sequence[tuple[str, Decimal | Fraction]],
) -> dict[str, tuple[int, bool]]:
    """Standard competition ranking: ties share a position, the next one is skipped."""
    ordered = sorted(totals, key=lambda item: item[1], reverse=True)
    counts: dict[Decimal | Fraction, int] = defaultdict(int)
    for _, total in ordered:
        counts[total] += 1
    positions: dict[str, tuple[int, bool]] = {}
    for index, (key, total) in enumerate(ordered):
        tied_with_previous = index > 0 and total == ordered[index - 1][1]
        position = positions[ordered[index - 1][0]][0] if tied_with_previous else index + 1
        positions[key] = (position, counts[total] > 1)
    return positions
