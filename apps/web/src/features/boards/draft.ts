/**
 * Board draft: position (1 … rows × columns) → pinned card key "<cardId>:<revision>". Pure helpers.
 * Positions are numbered row by row (feature 089); the bonus row follows the grid (feature 020).
 */
export type Draft = Record<number, string>

/** Rows and columns of a board (feature 089). */
export interface BoardShape {
  rows: number
  columns: number
}

export const MIN_BOARD_SIDE = 3
export const MAX_BOARD_SIDE = 10
export const DEFAULT_BOARD_SIDE = 6
export const BOARD_SIDES = Array.from(
  { length: MAX_BOARD_SIDE - MIN_BOARD_SIDE + 1 },
  (_, index) => MIN_BOARD_SIDE + index,
)
export const DEFAULT_BOARD_SHAPE: BoardShape = {
  rows: DEFAULT_BOARD_SIDE,
  columns: DEFAULT_BOARD_SIDE,
}

/** The shape of a loaded board; a missing board (or side) is the default 6. */
export function shapeOf(board?: Partial<BoardShape> | null): BoardShape {
  return {
    rows: board?.rows ?? DEFAULT_BOARD_SIDE,
    columns: board?.columns ?? DEFAULT_BOARD_SIDE,
  }
}

export function gridCountOf(shape: BoardShape): number {
  return shape.rows * shape.columns
}

export function positionsOf(shape: BoardShape): number[] {
  return Array.from({ length: gridCountOf(shape) }, (_, index) => index + 1)
}

/** Bonus-row positions after the grid (feature 020): rows × columns + 1 … + slots. */
export function bonusPositionsOf(shape: BoardShape, slots: number): number[] {
  return Array.from({ length: slots }, (_, index) => gridCountOf(shape) + index + 1)
}

/** Grid positions first, then the bonus row. */
export function slotsOf(shape: BoardShape, slots: number): number[] {
  return [...positionsOf(shape), ...bonusPositionsOf(shape, slots)]
}

export function isBonusPosition(position: number, shape: BoardShape): boolean {
  return position > gridCountOf(shape)
}

/** 1-based slot of a bonus position. */
export function bonusIndexOf(position: number, shape: BoardShape): number {
  return position - gridCountOf(shape)
}

/** 1 … count, for row or column labels. */
export function axisOf(count: number): number[] {
  return Array.from({ length: count }, (_, index) => index + 1)
}

export function cardKey(cardId: string, revision: number): string {
  return `${cardId}:${revision}`
}

export function cardIdOf(key: string): string {
  return key.split(':')[0]
}

export function revisionOf(key: string): number {
  return Number(key.split(':')[1])
}

export function rowOf(position: number, shape: BoardShape): number {
  return Math.floor((position - 1) / shape.columns) + 1
}

export function columnOf(position: number, shape: BoardShape): number {
  return ((position - 1) % shape.columns) + 1
}

export function positionAt(row: number, column: number, shape: BoardShape): number {
  return (row - 1) * shape.columns + column
}

function occupiedPositions(draft: Draft): number[] {
  return Object.keys(draft)
    .map(Number)
    .filter((position) => draft[position])
    .sort((a, b) => a - b)
}

export function emptyPositions(draft: Draft, shape: BoardShape, bonusSlots = 0): number[] {
  return slotsOf(shape, bonusSlots).filter((position) => !draft[position])
}

export function hasCard(draft: Draft, cardId: string): boolean {
  return Object.values(draft).some((key) => cardIdOf(key) === cardId)
}

/** Places a card in `position` (when empty) or the first empty position; null when impossible. */
export function placeCard(
  draft: Draft,
  key: string,
  shape: BoardShape,
  position?: number,
  bonusSlots = 0,
): { draft: Draft; position: number } | null {
  if (hasCard(draft, cardIdOf(key))) return null
  const target =
    position !== undefined && !draft[position]
      ? position
      : emptyPositions(draft, shape, bonusSlots)[0]
  if (target === undefined) return null
  return { draft: { ...draft, [target]: key }, position: target }
}

export function removeCard(draft: Draft, position: number): Draft {
  const next = { ...draft }
  delete next[position]
  return next
}

/** Moves a card to another position, swapping with the card already there. */
export function moveCard(draft: Draft, from: number, to: number): Draft {
  if (from === to || !draft[from]) return draft
  const next = { ...draft, [to]: draft[from] }
  if (draft[to]) next[from] = draft[to]
  else delete next[from]
  return next
}

/** Fills empty positions in order with the given keys, skipping cards already on the board. */
export function fillEmpty(draft: Draft, keys: string[], shape: BoardShape, bonusSlots = 0): Draft {
  let next = draft
  for (const key of keys) {
    const placed = placeCard(next, key, shape, undefined, bonusSlots)
    if (placed) next = placed.draft
    if (!emptyPositions(next, shape, bonusSlots).length) break
  }
  return next
}

/**
 * Changes the board shape keeping every card in its row and column (014 FR-006, 089 FR-006).
 * Cards outside the new area are dropped and returned in position order (FR-007).
 */
export function resizeDraft(
  draft: Draft,
  from: BoardShape,
  to: BoardShape,
  bonusSlots = 0,
): { draft: Draft; removed: string[]; bonusSlots: number } {
  const next: Draft = {}
  const removed: string[] = []
  // The bonus row can't be longer than a board row; its cards keep their slot.
  const keptSlots = Math.min(bonusSlots, to.columns)
  for (const position of occupiedPositions(draft)) {
    if (isBonusPosition(position, from)) {
      const slot = bonusIndexOf(position, from)
      if (slot <= keptSlots) next[gridCountOf(to) + slot] = draft[position]
      else removed.push(draft[position])
      continue
    }
    const row = rowOf(position, from)
    const column = columnOf(position, from)
    if (row > to.rows || column > to.columns) removed.push(draft[position])
    else next[positionAt(row, column, to)] = draft[position]
  }
  return { draft: next, removed, bonusSlots: keptSlots }
}

/** Changes the number of bonus slots; cards in removed slots are returned (feature 020). */
export function resizeBonusRow(
  draft: Draft,
  shape: BoardShape,
  to: number,
): { draft: Draft; removed: string[] } {
  const next: Draft = {}
  const removed: string[] = []
  for (const position of occupiedPositions(draft)) {
    if (isBonusPosition(position, shape) && bonusIndexOf(position, shape) > to)
      removed.push(draft[position])
    else next[position] = draft[position]
  }
  return { draft: next, removed }
}

export function sameDraft(a: Draft, b: Draft): boolean {
  const positions = new Set([...occupiedPositions(a), ...occupiedPositions(b)])
  return [...positions].every((position) => a[position] === b[position])
}

export function toPositions(draft: Draft) {
  return occupiedPositions(draft).map((position) => ({
    position,
    card_id: cardIdOf(draft[position]),
    card_revision: revisionOf(draft[position]),
  }))
}
