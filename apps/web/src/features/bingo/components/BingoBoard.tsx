import { useTranslation } from 'react-i18next'
import { axisOf, type BoardShape } from '../../boards/draft'
import { gridColumns, sameCellWidth } from '../../boards/gridStyle'
import type { Tile, TileMatch } from '../types'
import { HiddenTileSpace } from './HideCompleted'
import { TileCard } from './TileCard'

const WIKI_URL = 'https://oldschool.runescape.wiki/'
const AXIS_PX = 20
const GAP_PX = 8

interface BingoBoardProps {
  tiles: Tile[]
  /** Rows and columns of the published board (feature 089). */
  shape: BoardShape
  /** Per-tile match state while a search or filter is active; null when not filtering. */
  matches: Map<string, TileMatch> | null
  selectedId: string | null
  onSelect: (tile: Tile) => void
  /** Own team's rows and columns with the bonus earned (feature 070). */
  completedRows?: number[]
  completedColumns?: number[]
  /** Completed tiles shown as blank spaces (feature 118). */
  hiddenIds?: ReadonlySet<string>
}

/** Axis label; a check replaces the number once that line's bonus is earned (070 FR-005). */
function AxisLabel({ line, done, className }: { line: number; done: boolean; className: string }) {
  return (
    <span className={`${className} ${done ? 'text-rs-success-text' : ''}`}>
      {done ? '✓' : line}
    </span>
  )
}

/** Labeled rows × columns grid (board-a-desktop). Positions never move when filtering. */
export function BingoBoard({
  tiles,
  shape,
  matches,
  selectedId,
  onSelect,
  completedRows = [],
  completedColumns = [],
  hiddenIds,
}: BingoBoardProps) {
  const { t } = useTranslation()
  const axis = 'text-center text-xs font-semibold text-rs-muted'
  const rows = axisOf(shape.rows)
  const columns = axisOf(shape.columns)
  const grid = gridColumns(AXIS_PX, shape.columns)
  const bonusTiles = tiles.filter((tile) => tile.bonus).sort((a, b) => a.col - b.col)
  return (
    <section
      aria-label={t('board.gridLabel', { ...shape })}
      className="flex min-w-0 flex-1 flex-col gap-2"
    >
      <div
        data-board-frame
        className="flex flex-col gap-2"
        style={sameCellWidth(AXIS_PX, GAP_PX, shape.columns)}
      >
        <div className="grid gap-2" style={grid} aria-hidden="true">
          <span />
          {columns.map((col) => (
            <AxisLabel
              key={col}
              line={col}
              done={completedColumns.includes(col)}
              className={axis}
            />
          ))}
        </div>
        {rows.map((row) => (
          <div key={row} className="grid items-stretch gap-2" style={grid}>
            <span aria-hidden="true" className="self-center text-center">
              <AxisLabel line={row} done={completedRows.includes(row)} className={axis} />
            </span>
            {columns.map((col) => {
              const tile = tiles.find((item) => !item.bonus && item.row === row && item.col === col)
              if (!tile) return <span key={col} aria-hidden="true" />
              if (hiddenIds?.has(tile.id)) return <HiddenTileSpace key={tile.id} />
              return (
                <TileCard
                  key={tile.id}
                  tile={tile}
                  match={matches?.get(tile.id)}
                  selected={tile.id === selectedId}
                  onSelect={onSelect}
                />
              )
            })}
          </div>
        ))}
        {bonusTiles.length > 0 && (
          <>
            {/* Divider starts at the cards, not at the row-number column. */}
            <div
              aria-hidden="true"
              className="mt-2 mb-1 border-t border-dashed border-rs-gold/60"
              style={{ marginLeft: AXIS_PX + GAP_PX }}
            />
            <div
              role="group"
              aria-label={t('board.bonus.row')}
              className="grid items-stretch gap-2"
              style={grid}
            >
              <span className="self-center text-center text-sm text-rs-gold" aria-hidden="true">
                ★
              </span>
              {bonusTiles.map((tile) =>
                hiddenIds?.has(tile.id) ? (
                  <HiddenTileSpace key={tile.id} />
                ) : (
                  <TileCard
                    key={tile.id}
                    tile={tile}
                    match={matches?.get(tile.id)}
                    selected={tile.id === selectedId}
                    onSelect={onSelect}
                  />
                ),
              )}
            </div>
          </>
        )}
      </div>
      <p className="m-0 ml-7 mt-1.5 text-xs text-rs-muted">
        {t('board.attribution.prefix')}{' '}
        <a
          href={WIKI_URL}
          target="_blank"
          rel="noreferrer"
          className="text-rs-gold-bright hover:text-rs-gold-hover"
        >
          OSRS Wiki
        </a>
        . {t('board.attribution.fallback')}
      </p>
    </section>
  )
}
