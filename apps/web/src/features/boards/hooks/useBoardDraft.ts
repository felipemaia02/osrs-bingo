import { useEffect, useState } from 'react'
import {
  DEFAULT_BOARD_SHAPE,
  cardKey,
  gridCountOf,
  fillEmpty,
  moveCard,
  placeCard,
  removeCard,
  resizeBonusRow,
  resizeDraft,
  sameDraft,
  shapeOf,
  toPositions,
  type BoardShape,
  type Draft,
} from '../draft'
import {
  DEFAULT_BONUS_CAP,
  type BoardSavePayload,
  type BonusScoring,
  type EventBoard,
} from '../types'

function fromBoard(board: EventBoard | null | undefined): Draft {
  return Object.fromEntries(
    (board?.positions ?? []).map((position) => [
      position.position,
      cardKey(position.card.card_id, position.card.card_revision),
    ]),
  )
}

export interface LineBonuses {
  row: number | null
  column: number | null
}

function bonusesOf(board: EventBoard | null | undefined): LineBonuses {
  return { row: board?.row_bonus ?? null, column: board?.column_bonus ?? null }
}

function bonusScoringOf(board: EventBoard | null | undefined): BonusScoring {
  return { mode: board?.bonus_scoring ?? 'completion', cap: board?.bonus_cap ?? DEFAULT_BONUS_CAP }
}

/** Local, unsaved board draft derived from the saved board (feature 007 save contract). */
export function useBoardDraft(board: EventBoard | null | undefined, loaded: boolean) {
  const [draft, setDraft] = useState<Draft>({})
  const [shape, setShape] = useState<BoardShape>(DEFAULT_BOARD_SHAPE)
  const [bonuses, setBonuses] = useState<LineBonuses>(bonusesOf(board))
  const [bonusSlots, setBonusSlots] = useState(board?.bonus_slots ?? 0)
  const [bonusScoring, setBonusScoring] = useState<BonusScoring>(bonusScoringOf(board))
  const saved = fromBoard(board)

  useEffect(() => {
    if (!loaded) return
    setDraft(fromBoard(board))
    setShape(shapeOf(board))
    setBonuses(bonusesOf(board))
    setBonusSlots(board?.bonus_slots ?? 0)
    setBonusScoring(bonusScoringOf(board))
  }, [board, loaded])

  return {
    draft,
    shape,
    total: gridCountOf(shape) + bonusSlots,
    bonusSlots,
    dirty:
      shape.rows !== shapeOf(board).rows ||
      shape.columns !== shapeOf(board).columns ||
      bonusSlots !== (board?.bonus_slots ?? 0) ||
      bonusScoring.mode !== bonusScoringOf(board).mode ||
      bonusScoring.cap !== bonusScoringOf(board).cap ||
      bonuses.row !== bonusesOf(board).row ||
      bonuses.column !== bonusesOf(board).column ||
      !sameDraft(draft, saved),
    bonuses,
    bonusScoring,
    setBonusScoring,
    setBonus: (line: keyof LineBonuses, value: number | null) =>
      setBonuses((current) => ({ ...current, [line]: value })),
    place: (key: string, position?: number) => {
      const placed = placeCard(draft, key, shape, position, bonusSlots)
      if (placed) setDraft(placed.draft)
      return placed?.position ?? null
    },
    remove: (position: number) => setDraft((current) => removeCard(current, position)),
    move: (from: number, to: number) => setDraft((current) => moveCard(current, from, to)),
    fill: (keys: string[]) => setDraft((current) => fillEmpty(current, keys, shape, bonusSlots)),
    clear: () => setDraft({}),
    /** Cards that would leave the board if it were resized to `to`. */
    cardsOutside: (to: BoardShape) => resizeDraft(draft, shape, to, bonusSlots).removed,
    resize: (to: BoardShape) => {
      const resized = resizeDraft(draft, shape, to, bonusSlots)
      setDraft(resized.draft)
      setBonusSlots(resized.bonusSlots)
      setShape(to)
    },
    /** Cards that would leave the bonus row if it had `slots` slots (feature 020). */
    cardsOutsideBonusRow: (slots: number) => resizeBonusRow(draft, shape, slots).removed,
    setBonusSlots: (slots: number) => {
      setDraft(resizeBonusRow(draft, shape, slots).draft)
      setBonusSlots(slots)
    },
    payload: (): BoardSavePayload => ({
      expected_revision: board?.revision ?? 0,
      rows: shape.rows,
      columns: shape.columns,
      row_bonus: bonuses.row,
      column_bonus: bonuses.column,
      bonus_slots: bonusSlots,
      bonus_scoring: bonusScoring.mode,
      bonus_cap: bonusScoring.cap,
      positions: toPositions(draft),
    }),
  }
}
