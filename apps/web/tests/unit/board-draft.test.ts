import { sameCellWidth } from '../../src/features/boards/gridStyle'
import {
  BOARD_SIDES,
  DEFAULT_BOARD_SHAPE,
  columnOf,
  emptyPositions,
  fillEmpty,
  moveCard,
  placeCard,
  removeCard,
  resizeBonusRow,
  resizeDraft,
  rowOf,
  sameDraft,
  toPositions,
  type BoardShape,
  type Draft,
} from '../../src/features/boards/draft'

const square = (side: number): BoardShape => ({ rows: side, columns: side })

describe('board draft', () => {
  it('places a card in the chosen empty position or the first empty one', () => {
    expect(placeCard({}, 'a:1', square(6), 5)).toEqual({ draft: { 5: 'a:1' }, position: 5 })
    expect(placeCard({ 1: 'a:1' }, 'b:1', square(6))).toEqual({
      draft: { 1: 'a:1', 2: 'b:1' },
      position: 2,
    })
    expect(placeCard({ 5: 'a:1' }, 'b:2', square(6), 5)?.position).toBe(1)
  })

  it('never places the same card twice, even in another revision', () => {
    expect(placeCard({ 1: 'a:1' }, 'a:2', square(6))).toBeNull()
  })

  it('reports a full board', () => {
    const full: Draft = Object.fromEntries(Array.from({ length: 36 }, (_, i) => [i + 1, `c${i}:1`]))
    expect(placeCard(full, 'z:1', square(6))).toBeNull()
    expect(emptyPositions(full, square(6))).toEqual([])
    expect(placeCard({ 1: 'a:1', 2: 'b:1', 3: 'c:1', 4: 'd:1' }, 'z:1', square(2))).toBeNull()
  })

  it('moves into an empty position and swaps with an occupied one', () => {
    expect(moveCard({ 1: 'a:1' }, 1, 7)).toEqual({ 7: 'a:1' })
    expect(moveCard({ 1: 'a:1', 2: 'b:1' }, 1, 2)).toEqual({ 1: 'b:1', 2: 'a:1' })
    const draft = { 1: 'a:1' }
    expect(moveCard(draft, 1, 1)).toBe(draft)
    expect(moveCard(draft, 3, 1)).toBe(draft)
  })

  it('fills empty positions in order without duplicates and keeps existing ones', () => {
    const filled = fillEmpty({ 2: 'a:1' }, ['a:1', 'b:1', 'c:1'], square(6))
    expect(filled).toEqual({ 1: 'b:1', 2: 'a:1', 3: 'c:1' })
  })

  it('removes, compares and serializes the draft', () => {
    expect(removeCard({ 1: 'a:1', 2: 'b:3' }, 1)).toEqual({ 2: 'b:3' })
    expect(sameDraft({ 1: 'a:1' }, { 1: 'a:1' })).toBe(true)
    expect(sameDraft({ 1: 'a:1' }, { 2: 'a:1' })).toBe(false)
    expect(toPositions({ 8: 'b:3', 1: 'a:1' })).toEqual([
      { position: 1, card_id: 'a', card_revision: 1 },
      { position: 8, card_id: 'b', card_revision: 3 },
    ])
    expect([rowOf(8, square(6)), columnOf(8, square(6))]).toEqual([2, 2])
    expect([rowOf(8, square(3)), columnOf(8, square(3))]).toEqual([3, 2])
  })

  it('resizes keeping rows and columns and reports cards outside the new area', () => {
    // 6×6: a at 1·1 (1), b at 2·3 (9), c at 1·5 (5), d at 5·1 (25)
    const draft: Draft = { 1: 'a:1', 9: 'b:1', 5: 'c:1', 25: 'd:1' }
    expect(resizeDraft(draft, square(6), square(4))).toEqual({
      draft: { 1: 'a:1', 7: 'b:1' },
      removed: ['c:1', 'd:1'],
      bonusSlots: 0,
    })
    expect(resizeDraft({ 1: 'a:1', 7: 'b:1' }, square(4), square(6))).toEqual({
      draft: { 1: 'a:1', 9: 'b:1' },
      removed: [],
      bonusSlots: 0,
    })
  })

  it('keeps bonus cards in their slot when the board size changes', () => {
    // 4×4 with 3 bonus slots: grid 1…16, bonus 17…19.
    const draft: Draft = { 1: 'a:1', 17: 'x:1', 19: 'z:1' }
    expect(resizeDraft(draft, square(4), square(6), 3)).toEqual({
      draft: { 1: 'a:1', 37: 'x:1', 39: 'z:1' },
      removed: [],
      bonusSlots: 3,
    })
    // A 3×3 board keeps at most 3 bonus slots: slot 3 stays (9 + 3 = 12).
    expect(resizeDraft({ 17: 'x:1', 20: 'w:1' }, square(4), square(3), 4)).toEqual({
      draft: { 10: 'x:1' },
      removed: ['w:1'],
      bonusSlots: 3,
    })
  })

  it('fills the grid before the bonus row and trims removed bonus slots', () => {
    const keys = Array.from({ length: 11 }, (_, index) => `k${index}:1`)
    const filled = fillEmpty({}, keys, square(3), 2)
    expect(Object.keys(filled).map(Number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
    expect(emptyPositions({}, square(3), 2)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])

    expect(resizeBonusRow({ 1: 'a:1', 10: 'b:1', 11: 'c:1' }, square(3), 1)).toEqual({
      draft: { 1: 'a:1', 10: 'b:1' },
      removed: ['c:1'],
    })
  })
})

describe('rows × columns boards (089)', () => {
  it('offers 3 to 10 per side and keeps 6×6 as the default', () => {
    expect(BOARD_SIDES).toEqual([3, 4, 5, 6, 7, 8, 9, 10])
    expect(DEFAULT_BOARD_SHAPE).toEqual({ rows: 6, columns: 6 })
  })

  it('numbers positions row by row with `columns` per row', () => {
    const shape = { rows: 7, columns: 6 }
    expect([rowOf(6, shape), columnOf(6, shape)]).toEqual([1, 6])
    expect([rowOf(7, shape), columnOf(7, shape)]).toEqual([2, 1])
    expect(emptyPositions({}, shape, 2).slice(-3)).toEqual([42, 43, 44])
  })

  it('keeps each card in its row and column when only the columns change', () => {
    // 3×4: a at 1·4 (4), b at 2·1 (5), c at 3·2 (10), bonus slots 13 and 14.
    const draft: Draft = { 4: 'a:1', 5: 'b:1', 10: 'c:1', 13: 'x:1', 14: 'y:1' }
    expect(resizeDraft(draft, { rows: 3, columns: 4 }, { rows: 3, columns: 5 }, 2)).toEqual({
      draft: { 4: 'a:1', 6: 'b:1', 12: 'c:1', 16: 'x:1', 17: 'y:1' },
      removed: [],
      bonusSlots: 2,
    })
    // Down to 3 columns: a (column 4) leaves; the bonus row keeps up to 3 slots.
    expect(resizeDraft(draft, { rows: 3, columns: 4 }, { rows: 4, columns: 3 }, 2)).toEqual({
      draft: { 4: 'b:1', 8: 'c:1', 13: 'x:1', 14: 'y:1' },
      removed: ['a:1'],
      bonusSlots: 2,
    })
  })

  it('fills the width with wide grids and keeps 6-column cells on narrower boards', () => {
    expect(sameCellWidth(40, 8, 10).width).toBe('calc(120px + 10 * ((100% - 120px) / 10))')
    expect(sameCellWidth(40, 8, 3).width).toBe('calc(64px + 3 * ((100% - 88px) / 6))')
  })
})
