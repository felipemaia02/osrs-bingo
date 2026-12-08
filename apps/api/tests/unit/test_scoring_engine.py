from decimal import Decimal
from fractions import Fraction

from app.modules.boards.shape import BoardShape
from app.modules.scoring.engine import (
    AcceptedDrop,
    LineBonuses,
    Tile,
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

SA, ZA = "saradomin", "zamorak"


def grid(
    size: int, score: int = 10, requirement: int = 8, columns: int | None = None
) -> list[Tile]:
    """A `size` x `columns` board (square when `columns` is omitted)."""
    width = columns or size
    return [
        Tile(
            position=(row - 1) * width + column,
            row=row,
            column=column,
            score=Decimal(score),
            requirement=Decimal(requirement),
        )
        for row in range(1, size + 1)
        for column in range(1, width + 1)
    ]


def drop(position: int, weight: float = 1, team: str = SA, player: str = "hal") -> AcceptedDrop:
    return AcceptedDrop(
        team_id=team,
        player_id=player,
        position=position,
        drop_key=f"item-{weight}",
        drop_name=f"Item {weight}",
        weight=decimal(weight),
        quantity=1,
    )


BONUSES = LineBonuses(row=25, column=30)


def test_partial_progress_awards_nothing_and_contribution_is_fractional() -> None:
    tiles = grid(6)
    score = score_team(SA, tiles, BoardShape(6, 6), [drop(1)], BONUSES)

    assert score.tiles[1].progress == 1 and not score.tiles[1].complete
    assert score.tiles[1].points == 0 and score.total == 0
    assert contributions(tiles, [drop(1)]) == {"hal": Fraction(5, 4)}


def test_tile_awards_its_score_once_at_or_above_the_requirement() -> None:
    tiles = grid(6)
    exact = score_team(SA, tiles, BoardShape(6, 6), [drop(1, 4), drop(1, 4)], BONUSES)
    above = score_team(SA, tiles, BoardShape(6, 6), [drop(1, 4), drop(1, 4), drop(1, 3)], BONUSES)

    assert exact.tiles[1].complete and exact.tile_points == 10
    assert above.tiles[1].progress == 11 and above.tile_points == 10
    assert above.tiles[1].drops["item-4"].count == 2
    assert above.tiles[1].drops["item-4"].progress == 8


def test_one_tile_can_complete_a_row_and_a_column_on_any_board_size() -> None:
    tiles = grid(3, requirement=1)
    first_row = [drop(position) for position in (1, 2, 3)]
    first_column = [drop(position) for position in (4, 7)]

    score = score_team(SA, tiles, BoardShape(3, 3), first_row + first_column, BONUSES)

    assert score.completed_rows == [1] and score.completed_columns == [1]
    assert score.completed_tiles == 5
    assert score.total == 5 * 10 + 25 + 30


def test_rectangular_board_rows_need_every_column_and_columns_every_row() -> None:
    """089: on 3 rows x 4 columns a row has 4 tiles and a column 3."""
    tiles = grid(3, requirement=1, columns=4)
    first_row = [drop(position) for position in (1, 2, 3, 4)]
    first_column = [drop(position) for position in (5, 9)]

    score = score_team(SA, tiles, BoardShape(3, 4), first_row + first_column, BONUSES)
    three_of_four = score_team(SA, tiles, BoardShape(3, 4), first_row[:3], BONUSES)

    assert score.completed_rows == [1] and score.completed_columns == [1]
    assert three_of_four.completed_rows == [] and three_of_four.completed_columns == []
    assert max_total(tiles, BoardShape(3, 4), BONUSES) == Decimal(12 * 10 + 3 * 25 + 4 * 30)
    lines = closest_lines(three_of_four, BoardShape(3, 4), BONUSES)
    assert (lines[0].axis, lines[0].completed, lines[0].total) == ("row", 3, 4)
    assert all(line.total == 3 for line in lines if line.axis == "column")


def test_other_teams_drops_and_unknown_positions_are_ignored() -> None:
    tiles = grid(3, requirement=1)
    score = score_team(SA, tiles, BoardShape(3, 3), [drop(1, team=ZA), drop(99)], BONUSES)

    assert score.total == 0 and score.completed_tiles == 0


def test_events_without_rules_award_no_line_bonus() -> None:
    tiles = grid(3, requirement=1)
    row = [drop(position) for position in (1, 2, 3)]

    score = score_team(SA, tiles, BoardShape(3, 3), row, LineBonuses(row=None, column=None))

    assert score.completed_rows == [1] and score.row_points == 0 and score.total == 30


def test_contribution_stops_once_the_tile_is_complete_and_stays_exact() -> None:
    """112: drops after completion add nothing; the shares add up to the tile's points."""
    tiles = grid(3, score=10, requirement=3)
    drops = [drop(1, player="hal"), drop(1, player="hal"), drop(1, player="pete"), drop(1)]

    totals = contributions(tiles, drops)

    assert totals["hal"] == Fraction(20, 3)
    assert totals["pete"] == Fraction(10, 3)
    assert sum(totals.values()) == 10


def test_a_drop_counts_only_the_progress_still_missing() -> None:
    """112, the organizer's example: at 8 of 10, a drop worth 5 adds 2 progress, 2 points."""
    tiles = grid(3, score=10, requirement=10)
    drops = [drop(1, player="hal", weight=8), drop(1, player="coffee", weight=5)]

    assert drop_shares(tiles, drops) == [8, 2]
    assert completed_tiles(tiles, drops) == {(SA, 1)}
    assert completed_tiles(tiles, drops[:1]) == set()


def test_ties_share_the_position_and_skip_the_next() -> None:
    positions = competition_positions(
        [("sa", Decimal(167)), ("za", Decimal(142)), ("gu", Decimal(142)), ("ba", Decimal(98))]
    )

    assert positions == {"sa": (1, False), "za": (2, True), "gu": (2, True), "ba": (4, False)}


def test_decimal_keeps_short_float_values() -> None:
    assert decimal(0.1) + decimal(0.2) == Decimal("0.3")


def test_bonus_cards_score_on_their_own_and_never_complete_lines() -> None:
    bonus_row = [
        Tile(
            position=9 + slot,
            row=4,
            column=slot,
            score=Decimal(20),
            requirement=Decimal(1),
            bonus=True,
        )
        for slot in (1, 2, 3)
    ]
    tiles = [*grid(3, requirement=1), *bonus_row]
    first_row_and_bonus_row = [drop(position) for position in (1, 2, 3, 10, 11, 12)]

    score = score_team(SA, tiles, BoardShape(3, 3), first_row_and_bonus_row, BONUSES)

    assert score.completed_rows == [1] and score.completed_columns == []
    assert (score.completed_tiles, score.tile_points) == (3, 30)
    assert (score.completed_bonus, score.bonus_points) == (3, 60)
    assert score.total == 30 + 25 + 60


def test_max_total_adds_every_tile_row_and_column_bonus() -> None:
    bonus_card = Tile(
        position=10, row=4, column=1, score=Decimal(5), requirement=Decimal(1), bonus=True
    )
    tiles = [*grid(3), bonus_card]
    assert max_total(tiles, BoardShape(3, 3), LineBonuses(row=20, column=30)) == Decimal(
        9 * 10 + 5 + 3 * 50
    )
    assert max_total(tiles, BoardShape(3, 3), LineBonuses(row=None, column=None)) == Decimal(95)


def test_closest_lines_lists_incomplete_lines_with_fewest_tiles_missing() -> None:
    tiles = grid(3, requirement=1)
    # Row 1 complete; row 2 has 2/3; column 1 complete; column 2 has 2/3; column 3 has 1/3.
    drops = [drop(position) for position in (1, 2, 3, 4, 5, 7)]
    score = score_team(SA, tiles, BoardShape(3, 3), drops, LineBonuses(row=20, column=30))
    lines = closest_lines(score, BoardShape(3, 3), LineBonuses(row=20, column=30))
    assert [(line.axis, line.line, line.completed, line.bonus) for line in lines] == [
        ("row", 2, 2, 20),
        ("column", 2, 2, 30),
        ("row", 3, 1, 20),
    ]
    empty = score_team(SA, tiles, BoardShape(3, 3), [], LineBonuses(row=20, column=30))
    assert closest_lines(empty, BoardShape(3, 3), LineBonuses(row=20, column=30)) == []


def per_drop_card(position: int = 10, cap: int = 20) -> Tile:
    return Tile(
        position=position,
        row=4,
        column=1,
        score=Decimal(cap),
        requirement=Decimal(cap),
        bonus=True,
        per_drop=True,
    )


def test_per_drop_bonus_card_gives_each_drop_points_up_to_the_cap() -> None:
    tiles = [*grid(3), per_drop_card(cap=20)]

    partial = score_team(SA, tiles, BoardShape(3, 3), [drop(10, weight=3)], BONUSES)
    capped = score_team(
        SA, tiles, BoardShape(3, 3), [drop(10, 3), drop(10, 10), drop(10, 10)], BONUSES
    )

    assert (partial.bonus_points, partial.completed_bonus) == (3, 0)
    assert (capped.bonus_points, capped.completed_bonus) == (20, 1)
    assert capped.tiles[10].progress == 23
    assert capped.total == 20


def test_per_drop_shares_stop_at_the_cap_per_team_in_order() -> None:
    tiles = [per_drop_card(cap=20)]
    drops = [
        drop(10, 10, player="hal"),
        drop(10, 10, team=ZA, player="zed"),
        drop(10, 8, player="pete"),
        drop(10, 5, player="hal"),
    ]

    assert drop_shares(tiles, drops) == [10, 10, 8, 2]
    assert contributions(tiles, drops) == {"hal": 12, "zed": 10, "pete": 8}


def test_max_total_counts_a_per_drop_card_as_its_cap() -> None:
    tiles = [*grid(3), per_drop_card(cap=20)]
    assert max_total(tiles, BoardShape(3, 3), LineBonuses(row=None, column=None)) == Decimal(
        9 * 10 + 20
    )


def test_same_item_by_id_or_by_name_when_both_accept_any_version() -> None:
    guardian = {"name": "Tumeken's guardian", "item_ids": [27352], "match_by_name": True}
    assert same_item(guardian, {"name": "Pet (ToA)", "item_ids": [27352]})
    assert same_item(guardian, {"name": "TUMEKEN'S GUARDIAN", "item_ids": []})
    assert not same_item(guardian, {"name": "Tumeken's shadow", "item_ids": [27275]})
    one_version = {"name": "Tumeken's guardian", "item_ids": [1], "match_by_name": False}
    assert not same_item(guardian, one_version)
