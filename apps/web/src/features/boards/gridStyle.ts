import type { CSSProperties } from 'react'
import { DEFAULT_BOARD_SIDE } from './draft'

/** Columns for a labeled board grid: one axis column plus `columns` equal columns. */
export function gridColumns(axisPx: number, columns: number): CSSProperties {
  return { gridTemplateColumns: `${axisPx}px repeat(${columns}, minmax(0, 1fr))` }
}

/**
 * Width that keeps each cell as wide as on a 6-column board, so narrower boards
 * reuse the same cell size instead of stretching; wider boards (up to 10 columns,
 * feature 089) fill the width with smaller cells.
 */
export function sameCellWidth(axisPx: number, gapPx: number, columns: number): CSSProperties {
  const reference = Math.max(columns, DEFAULT_BOARD_SIDE)
  const fixed = axisPx + reference * gapPx
  return {
    width: `calc(${axisPx + columns * gapPx}px + ${columns} * ((100% - ${fixed}px) / ${reference}))`,
  }
}
