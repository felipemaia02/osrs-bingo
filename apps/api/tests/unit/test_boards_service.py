from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock

import pytest
from bson import ObjectId
from pydantic import ValidationError

from app.core.exceptions import ConflictError, NotFoundError
from app.modules.auth.schemas import CurrentUser
from app.modules.boards.models import BoardDocument
from app.modules.boards.repository import BoardRepository
from app.modules.boards.schemas import (
    BoardCardsUpdate,
    BoardPositionUpdate,
    BoardSave,
    BoardStatus,
    BonusScoring,
)
from app.modules.boards.service import BoardService, is_publishable_board
from app.modules.boards.shape import BoardShape, board_shape, grid_place
from app.modules.events.repository import EventRepository
from app.modules.events.schemas import EventStatus
from app.modules.tiles.models import CardDocument
from app.modules.tiles.repository import CardRepository
from app.modules.tiles.schemas import CardStatus

NOW = datetime(2026, 10, 3, 18, tzinfo=UTC)
ADMIN = CurrentUser(id="admin-id", discord_id="123", username="Admin", is_admin=True)
EVENT_ID = "66d000000000000000000001"
CARD_ID = "66d000000000000000000010"


def event_document(status: EventStatus = EventStatus.DRAFT) -> dict[str, object]:
    return {
        "_id": ObjectId(EVENT_ID),
        "name": "Summer Bingo",
        "description": None,
        "start_at": NOW,
        "end_at": NOW + timedelta(days=7),
        "status": status,
        "created_at": NOW,
        "updated_at": NOW,
    }


def card_document() -> CardDocument:
    return {
        "_id": ObjectId(CARD_ID),
        "slug": "vorkath",
        "status": CardStatus.ACTIVE,
        "current_revision": 1,
        "revisions": [
            {
                "revision": 1,
                "name": "Vorkath",
                "description": None,
                "difficulty": "High",
                "tile_score": 13,
                "completion_requirement": 8,
                "drops": [
                    {
                        "key": "skeletal-visage",
                        "name": "Skeletal Visage",
                        "progress_weight": 2,
                        "aliases": [],
                        "verification_note": None,
                        "counting_restriction": None,
                    }
                ],
                "wiki_image": None,
                "fallback_image_accepted": True,
                "rule_note": None,
                "provenance": {
                    "source": "admin",
                    "source_ref": None,
                    "source_cells": [],
                    "derived_from_revision": None,
                },
                "change_reason": "Initial",
                "created_by": ADMIN.id,
                "created_at": NOW,
            }
        ],
        "created_at": NOW,
        "updated_at": NOW,
    }


def saved_board(positions: list[dict[str, object]]) -> BoardDocument:
    return {
        "_id": ObjectId("66d000000000000000000099"),
        "event_id": ObjectId(EVENT_ID),
        "status": BoardStatus.DRAFT,
        "revision": 1,
        "positions": positions,
        "created_by": ADMIN.id,
        "updated_by": ADMIN.id,
        "created_at": NOW,
        "updated_at": NOW,
    }


@pytest.fixture
def repositories() -> tuple[AsyncMock, AsyncMock, AsyncMock]:
    boards = AsyncMock(spec=BoardRepository)
    cards = AsyncMock(spec=CardRepository)
    events = AsyncMock(spec=EventRepository)
    events.get.return_value = event_document()
    cards.get.return_value = card_document()
    boards.get_by_event.return_value = None
    return boards, cards, events


def retired_card_document() -> CardDocument:
    card = card_document()
    card["status"] = CardStatus.RETIRED
    return card


async def test_retired_card_cannot_be_newly_selected(
    repositories: tuple[AsyncMock, AsyncMock, AsyncMock],
) -> None:
    boards, cards, events = repositories
    cards.get.return_value = retired_card_document()
    service = BoardService(boards, cards, events)
    payload = BoardSave(
        expected_revision=0,
        positions=[{"position": 1, "card_id": CARD_ID, "card_revision": 1}],
    )

    with pytest.raises(ConflictError):
        await service.save(EVENT_ID, payload, ADMIN)
    boards.save_draft.assert_not_called()


async def test_retired_card_already_on_draft_board_can_be_saved_again(
    repositories: tuple[AsyncMock, AsyncMock, AsyncMock],
) -> None:
    boards, cards, events = repositories
    cards.get.return_value = retired_card_document()
    boards.get_by_event.return_value = saved_board(
        [
            {
                "position": 1,
                "row": 1,
                "column": 1,
                "card": {"card_id": CARD_ID, "card_revision": 1},
            }
        ]
    )
    boards.save_draft.side_effect = lambda event_id, positions, revision, actor, **_: saved_board(
        [position.model_dump(mode="python") for position in positions]
    )
    service = BoardService(boards, cards, events)
    payload = BoardSave(
        expected_revision=1,
        positions=[{"position": 7, "card_id": CARD_ID, "card_revision": 1}],
    )

    result = await service.save(EVENT_ID, payload, ADMIN)

    assert result.positions[0].position == 7
    assert result.positions[0].card.card_revision == 1


async def test_save_pins_exact_card_revision_values(
    repositories: tuple[AsyncMock, AsyncMock, AsyncMock],
) -> None:
    boards, cards, events = repositories
    service = BoardService(boards, cards, events)
    payload = BoardSave(
        expected_revision=0,
        positions=[{"position": 1, "card_id": CARD_ID, "card_revision": 1}],
    )

    async def save(
        event_id: str,
        positions: list[object],
        expected_revision: int,
        actor_id: str,
        **_: object,
    ) -> BoardDocument:
        serialized = [position.model_dump(mode="python") for position in positions]
        return saved_board(serialized)

    boards.save_draft.side_effect = save

    result = await service.save(EVENT_ID, payload, ADMIN)

    assert result.positions[0].card.tile_score == 13
    assert result.positions[0].card.difficulty.value == "High"
    assert result.positions[0].card.card_revision == 1
    assert result.positions[0].row == 1
    assert result.positions[0].column == 1


async def test_stale_board_save_is_rejected(
    repositories: tuple[AsyncMock, AsyncMock, AsyncMock],
) -> None:
    boards, cards, events = repositories
    boards.save_draft.return_value = None
    service = BoardService(boards, cards, events)
    payload = BoardSave(
        expected_revision=3,
        positions=[{"position": 1, "card_id": CARD_ID, "card_revision": 1}],
    )

    with pytest.raises(ConflictError, match="changed"):
        await service.save(EVENT_ID, payload, ADMIN)


async def test_public_board_hides_draft_event(
    repositories: tuple[AsyncMock, AsyncMock, AsyncMock],
) -> None:
    boards, cards, events = repositories
    events.get.return_value = event_document(EventStatus.DRAFT)

    with pytest.raises(NotFoundError):
        await BoardService(boards, cards, events).get_public(EVENT_ID)

    boards.get_by_event.assert_not_awaited()


def test_publishable_board_requires_every_unique_position_and_card() -> None:
    positions = [
        {
            "position": position,
            "card": {
                "card_id": f"card-{position}",
                "fallback_image_accepted": True,
            },
        }
        for position in range(1, 37)
    ]

    assert is_publishable_board({"positions": positions}) is True
    positions[-1]["card"] = positions[0]["card"]
    assert is_publishable_board({"positions": positions}) is False


def full_board(rows: int, columns: int, filled: int | None = None) -> dict[str, object]:
    count = rows * columns if filled is None else filled
    return {
        "rows": rows,
        "columns": columns,
        "positions": [
            {
                "position": position,
                "card": {"card_id": f"card-{position}", "fallback_image_accepted": True},
            }
            for position in range(1, count + 1)
        ],
    }


async def test_save_computes_row_and_column_from_the_board_shape(
    repositories: tuple[AsyncMock, AsyncMock, AsyncMock],
) -> None:
    """089: positions go row by row, `columns` per row."""
    boards, cards, events = repositories
    boards.save_draft.side_effect = lambda event_id, positions, revision, actor, **_: {
        **saved_board([position.model_dump(mode="python") for position in positions]),
        "rows": _["shape"].rows,
        "columns": _["shape"].columns,
    }
    payload = BoardSave(
        expected_revision=0,
        rows=7,
        columns=4,
        positions=[{"position": 6, "card_id": CARD_ID, "card_revision": 1}],
    )

    result = await BoardService(boards, cards, events).save(EVENT_ID, payload, ADMIN)

    assert (result.rows, result.columns) == (7, 4)
    assert (result.positions[0].row, result.positions[0].column) == (2, 2)
    assert boards.save_draft.await_args.kwargs["shape"] == BoardShape(7, 4)


@pytest.mark.parametrize(("rows", "columns"), [(2, 6), (6, 2), (11, 6), (6, 11)])
def test_board_sides_must_be_between_three_and_ten(rows: int, columns: int) -> None:
    with pytest.raises(ValidationError):
        BoardSave(expected_revision=0, rows=rows, columns=columns, positions=[])


def test_ten_by_ten_board_places_the_last_card_on_row_ten() -> None:
    """089: 10x10 boards take 100 grid positions plus a bonus row of up to 10."""
    BoardSave(expected_revision=0, rows=10, columns=10, positions=[], bonus_slots=10)
    assert grid_place(100, BoardShape(10, 10)) == (10, 10, False)
    assert grid_place(110, BoardShape(10, 10)) == (11, 10, True)


def test_rectangular_board_numbers_positions_row_by_row() -> None:
    shape = BoardShape(rows=7, columns=6)
    assert grid_place(6, shape) == (1, 6, False)
    assert grid_place(7, shape) == (2, 1, False)
    assert grid_place(42, shape) == (7, 6, False)
    assert grid_place(43, shape) == (8, 1, True)


def test_board_positions_must_fit_the_board_size() -> None:
    with pytest.raises(ValidationError, match="fit the board size"):
        BoardSave(
            expected_revision=0,
            rows=4,
            columns=3,
            positions=[{"position": 13, "card_id": CARD_ID, "card_revision": 1}],
        )


def test_publishable_board_requires_every_position_of_its_shape() -> None:
    assert is_publishable_board(full_board(5, 5, filled=24)) is False
    assert is_publishable_board(full_board(5, 5)) is True
    assert is_publishable_board(full_board(3, 4)) is True
    assert is_publishable_board(full_board(4, 3, filled=9)) is False


def test_older_boards_read_their_shape_from_size() -> None:
    """Before 089 boards stored a square `size`; before 014 they had none (6x6)."""
    assert board_shape({"size": 4}) == BoardShape(4, 4)
    assert board_shape({}) == BoardShape(6, 6)
    assert board_shape({"rows": 7, "columns": 5, "size": 4}) == BoardShape(7, 5)
    legacy = full_board(6, 6)
    del legacy["rows"], legacy["columns"]

    assert is_publishable_board(legacy) is True
    response = BoardService._response(saved_board([]))
    assert (response.rows, response.columns) == (6, 6)


async def test_save_stores_the_line_bonuses(
    repositories: tuple[AsyncMock, AsyncMock, AsyncMock],
) -> None:
    boards, cards, events = repositories
    boards.save_draft.side_effect = lambda event_id, positions, revision, actor, **settings: {
        **saved_board([position.model_dump(mode="python") for position in positions]),
        **settings,
    }
    payload = BoardSave(expected_revision=0, row_bonus=25, column_bonus=0, positions=[])

    result = await BoardService(boards, cards, events).save(EVENT_ID, payload, ADMIN)

    assert (result.row_bonus, result.column_bonus) == (25, 0)
    assert boards.save_draft.await_args.kwargs["row_bonus"] == 25


def test_line_bonuses_are_bounded() -> None:
    with pytest.raises(ValidationError):
        BoardSave(expected_revision=0, row_bonus=1001, positions=[])


def test_bonus_row_positions_follow_the_grid() -> None:
    assert grid_place(9, BoardShape(3, 3)) == (3, 3, False)
    assert grid_place(10, BoardShape(3, 3)) == (4, 1, True)
    assert grid_place(12, BoardShape(3, 3)) == (4, 3, True)


def test_bonus_row_is_bounded_by_the_number_of_columns() -> None:
    with pytest.raises(ValidationError, match="longer than a board row"):
        BoardSave(expected_revision=0, rows=5, columns=3, bonus_slots=4, positions=[])
    BoardSave(expected_revision=0, rows=3, columns=5, bonus_slots=5, positions=[])
    with pytest.raises(ValidationError, match="fit the board size"):
        BoardSave(
            expected_revision=0,
            rows=3,
            columns=3,
            bonus_slots=2,
            positions=[{"position": 12, "card_id": CARD_ID, "card_revision": 1}],
        )


def test_publishable_board_needs_every_created_bonus_slot() -> None:
    board = full_board(3, 3)
    board["bonus_slots"] = 2
    assert is_publishable_board(board) is False
    board["positions"] = [
        *board["positions"],  # type: ignore[list-item]
        *(
            {
                "position": position,
                "card": {"card_id": f"bonus-{position}", "fallback_image_accepted": True},
            }
            for position in (10, 11)
        ),
    ]
    assert is_publishable_board(board) is True


def live_board(card_revision: int = 1) -> BoardDocument:
    """Published 1-square board whose square shows Vorkath revision `card_revision` (036)."""
    snapshot = {
        "card_id": CARD_ID,
        "slug": "vorkath",
        "card_revision": card_revision,
        **{
            key: value
            for key, value in card_document()["revisions"][0].items()
            if key not in {"revision", "change_reason", "created_by", "created_at"}
        },
    }
    board = saved_board([{"position": 1, "row": 1, "column": 1, "card": snapshot}])
    board["status"] = BoardStatus.PUBLISHED
    return board


def card_with_revision_two() -> CardDocument:
    card = card_document()
    second = {**card["revisions"][0], "revision": 2, "completion_requirement": 6}
    card["revisions"].append(second)
    card["current_revision"] = 2
    return card


async def test_a_live_square_moves_to_a_newer_revision_with_a_reason(
    repositories: tuple[AsyncMock, AsyncMock, AsyncMock],
) -> None:
    boards, cards, events = repositories
    events.get.return_value = event_document(EventStatus.ACTIVE)
    boards.get_by_event.return_value = live_board()
    cards.get.return_value = card_with_revision_two()
    updated = live_board(2)
    updated["positions"][0]["updates"] = [
        {
            "from_revision": 1,
            "to_revision": 2,
            "reason": "Requirement was too high",
            "updated_by_name": ADMIN.username,
            "updated_at": NOW,
        }
    ]
    boards.replace_card.return_value = updated

    response = await BoardService(boards, cards, events).update_position(
        EVENT_ID,
        1,
        BoardPositionUpdate(card_revision=2, reason="  Requirement  was too high "),
        ADMIN,
    )

    event_id, revision, position, snapshot, record = boards.replace_card.await_args.args
    assert (event_id, revision, position) == (EVENT_ID, 1, 1)
    assert snapshot["card_revision"] == 2 and snapshot["completion_requirement"] == 6
    assert record["reason"] == "Requirement was too high" and record["from_revision"] == 1
    assert record["updated_by"] == ADMIN.id
    assert response.positions[0].updates[0].reason == "Requirement was too high"


@pytest.mark.parametrize(
    ("event_status", "card_revision", "message"),
    [
        (EventStatus.DRAFT, 2, "active event"),
        (EventStatus.ACTIVE, 1, "newer revision"),
    ],
)
async def test_live_fixes_need_an_active_event_and_a_newer_revision(
    repositories: tuple[AsyncMock, AsyncMock, AsyncMock],
    event_status: EventStatus,
    card_revision: int,
    message: str,
) -> None:
    boards, cards, events = repositories
    events.get.return_value = event_document(event_status)
    boards.get_by_event.return_value = live_board()
    cards.get.return_value = card_with_revision_two()

    with pytest.raises(ConflictError, match=message):
        await BoardService(boards, cards, events).update_position(
            EVENT_ID, 1, BoardPositionUpdate(card_revision=card_revision, reason="fix"), ADMIN
        )
    boards.replace_card.assert_not_awaited()


def two_square_live_board() -> BoardDocument:
    board = live_board()
    other = {**board["positions"][0], "position": 2, "column": 2}
    other["card"] = {**other["card"], "card_id": "other-card"}
    board["positions"].append(other)
    return board


async def test_update_all_moves_only_outdated_squares_in_one_write(
    repositories: tuple[AsyncMock, AsyncMock, AsyncMock],
) -> None:
    """067: every square whose card has a newer active revision, with one reason."""
    boards, cards, events = repositories
    events.get.return_value = event_document(EventStatus.ACTIVE)
    boards.get_by_event.return_value = two_square_live_board()
    # Square 1's card has revision 2; square 2's card is still on revision 1.
    cards.get.side_effect = lambda card_id: (
        card_with_revision_two() if card_id != "other-card" else card_document()
    )
    boards.replace_positions.return_value = live_board(2)

    await BoardService(boards, cards, events).update_all_cards(
        EVENT_ID, BoardCardsUpdate(reason=" Weights fixed "), ADMIN
    )

    event_id, revision, positions, updated_by = boards.replace_positions.await_args.args
    assert (event_id, revision, updated_by) == (EVENT_ID, 1, ADMIN.id)
    moved, kept = positions
    assert moved["card"]["card_revision"] == 2 and moved["card"]["completion_requirement"] == 6
    assert moved["updates"][-1]["reason"] == "Weights fixed"
    assert moved["updates"][-1]["from_revision"] == 1
    assert kept["card"]["card_revision"] == 1 and "updates" not in kept
    boards.replace_card.assert_not_awaited()


async def test_update_all_needs_something_newer_and_skips_retired_cards(
    repositories: tuple[AsyncMock, AsyncMock, AsyncMock],
) -> None:
    boards, cards, events = repositories
    events.get.return_value = event_document(EventStatus.ACTIVE)
    boards.get_by_event.return_value = live_board()
    retired = card_with_revision_two()
    retired["status"] = CardStatus.RETIRED
    cards.get.return_value = retired

    with pytest.raises(ConflictError, match="already up to date"):
        await BoardService(boards, cards, events).update_all_cards(
            EVENT_ID, BoardCardsUpdate(reason="fix"), ADMIN
        )
    boards.replace_positions.assert_not_awaited()


async def test_update_all_is_only_for_the_active_board(
    repositories: tuple[AsyncMock, AsyncMock, AsyncMock],
) -> None:
    boards, cards, events = repositories
    events.get.return_value = event_document(EventStatus.DRAFT)
    boards.get_by_event.return_value = live_board()

    with pytest.raises(ConflictError, match="active event"):
        await BoardService(boards, cards, events).update_all_cards(
            EVENT_ID, BoardCardsUpdate(reason="fix"), ADMIN
        )


async def test_board_save_keeps_the_bonus_scoring_setting(
    repositories: tuple[AsyncMock, AsyncMock, AsyncMock],
) -> None:
    boards, cards, events = repositories
    service = BoardService(boards, cards, events)
    payload = BoardSave(expected_revision=0, bonus_scoring="per_drop", bonus_cap=15, positions=[])

    async def save(*_: object, **settings: object) -> BoardDocument:
        return {**saved_board([]), **settings}  # type: ignore[typeddict-item]

    boards.save_draft.side_effect = save

    result = await service.save(EVENT_ID, payload, ADMIN)

    assert (result.bonus_scoring, result.bonus_cap) == (BonusScoring.PER_DROP, 15)


def test_boards_before_087_score_bonus_cards_on_completion() -> None:
    from app.modules.boards.service import board_bonus_cap, board_bonus_scoring

    assert (board_bonus_scoring({}), board_bonus_cap({})) == (BonusScoring.COMPLETION, 20)


def test_bonus_cap_is_bounded() -> None:
    with pytest.raises(ValidationError):
        BoardSave(expected_revision=0, bonus_cap=0, positions=[])
    with pytest.raises(ValidationError):
        BoardSave(expected_revision=0, bonus_cap=1001, positions=[])
