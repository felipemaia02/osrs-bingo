import StarIcon from '@mui/icons-material/Star'
import { useTranslation } from 'react-i18next'
import { shortNameOf } from '../../../lib/text/shortName'
import { axisOf, type BoardShape } from '../../boards/draft'
import { gridColumns } from '../../boards/gridStyle'
import type { FilterSummary } from '../hooks/useFilterSummary'
import { HiddenTileSpace } from './HideCompleted'
import type { Tile, TileMatch, TileTier } from '../types'

const AXIS_PX = 14
/** Difficulty as a medal star: bronze Easy, silver Medium, gold Hard (feature 025). */
const STAR_COLOR: Record<TileTier, string> = {
  Low: 'text-rs-bronze',
  Mid: 'text-rs-silver',
  High: 'text-rs-gold',
  Raid: 'text-rs-raid',
  MegaRare: 'text-rs-megarare',
}

interface MiniMapProps {
  tiles: Tile[]
  shape: BoardShape
  matches: Map<string, TileMatch> | null
  summary: FilterSummary | null
  currentId: string | null
  onSelect: (tile: Tile) => void
  /** Completed tiles shown as blank spaces (feature 118). */
  hiddenIds?: ReadonlySet<string>
}

const LONG_WORD = 8

/** Two short words wrap; one long word shrinks a little and ends in "…" instead of breaking. */
function shortNameClass(name: string): string {
  const short = shortNameOf(name)
  if (short.includes(' ')) return 'line-clamp-2 max-w-full text-center'
  return `max-w-full truncate text-center ${short.length > LONG_WORD ? 'text-[9px]' : ''}`
}

/** Mobile rows × columns overview: short name and a difficulty star per cell; tap to show it (025). */
export function MiniMap({
  tiles,
  shape,
  matches,
  summary,
  currentId,
  onSelect,
  hiddenIds,
}: MiniMapProps) {
  const { t } = useTranslation()
  const rows = axisOf(shape.rows)
  const columns = axisOf(shape.columns)
  const grid = gridColumns(AXIS_PX, shape.columns)
  const axis = 'text-center text-[11px] font-semibold text-rs-muted'

  function renderCell(tile: Tile) {
    if (hiddenIds?.has(tile.id)) return <HiddenTileSpace key={tile.id} compact />
    const match = matches?.get(tile.id)
    const hit = match?.matches === true
    const dimmed = match !== undefined && !match.matches
    const progress = tile.progress
    // Partial progress at a glance (feature 104); a complete tile is already green.
    const percent =
      progress && !progress.complete && progress.value > 0
        ? Math.min(100, (progress.value / progress.requirement) * 100)
        : null
    return (
      <button
        key={tile.id}
        type="button"
        onClick={() => onSelect(tile)}
        aria-label={[
          t('board.miniMap.cell', {
            name: tile.name,
            row: tile.row,
            column: tile.col,
            tier: t(`tile.tier.${tile.tier}`),
          }),
          progress && !progress.complete
            ? t('board.miniMap.progress', {
                value: progress.value,
                requirement: progress.requirement,
              })
            : null,
        ]
          .filter(Boolean)
          .join(', ')}
        aria-pressed={tile.id === currentId}
        data-board-tile="compact"
        className={`relative flex min-h-[48px] min-w-0 flex-col items-center justify-center rounded-[3px] border px-0.5 pb-1 pt-2.5 text-[10px] font-bold leading-[1.1] ${
          hit
            ? 'border-rs-gold-bright bg-rs-gold-bright text-rs-canvas'
            : tile.progress?.complete
              ? 'border-rs-success bg-rs-success-bg text-rs-success-text'
              : 'border-rs-border bg-rs-surface text-rs-text'
        } ${dimmed ? 'opacity-35' : ''} ${
          tile.id === currentId ? 'outline outline-2 outline-offset-2 outline-rs-gold-bright' : ''
        }`}
      >
        <StarIcon
          aria-hidden="true"
          sx={{ fontSize: 10 }}
          className={`absolute right-0.5 top-0.5 ${hit ? 'text-rs-canvas' : STAR_COLOR[tile.tier]}`}
        />
        <span className={shortNameClass(tile.name)}>{shortNameOf(tile.name)}</span>
        {tile.workers && tile.workers.length > 0 && (
          <span
            aria-hidden="true"
            className="absolute bottom-1.5 left-0.5 size-1.5 rounded-full bg-rs-gold-bright"
          />
        )}
        {percent !== null && (
          <span
            aria-hidden="true"
            className="absolute inset-x-0.5 bottom-0.5 h-[3px] overflow-hidden rounded-[2px] bg-rs-inset"
          >
            <span
              className={`block h-full ${hit ? 'bg-rs-canvas' : 'bg-rs-gold'}`}
              style={{ width: `${percent}%` }}
            />
          </span>
        )}
      </button>
    )
  }

  const bonusTiles = tiles.filter((tile) => tile.bonus).sort((a, b) => a.col - b.col)

  return (
    <section
      aria-label={t('board.miniMap.label')}
      data-board-frame
      className="flex flex-col gap-1.5 rounded border border-rs-border bg-rs-surface p-2.5"
    >
      <div className="flex items-baseline justify-between">
        <strong className="text-[13px]">{t('board.miniMap.title')}</strong>
        {summary && <span className="text-xs">{summary.short}</span>}
      </div>
      <div className="grid gap-1" style={grid} aria-hidden="true">
        <span />
        {columns.map((col) => (
          <span key={col} className={axis}>
            {col}
          </span>
        ))}
      </div>
      {rows.map((row) => (
        <div key={row} className="grid gap-1" style={grid}>
          <span className={`${axis} self-center`} aria-hidden="true">
            {row}
          </span>
          {columns.map((col) => {
            const tile = tiles.find((item) => !item.bonus && item.row === row && item.col === col)
            if (!tile) return <span key={col} aria-hidden="true" />
            return renderCell(tile)
          })}
        </div>
      ))}
      {bonusTiles.length > 0 && (
        <>
          {/* Divider starts at the cards, not at the row-number column. */}
          <div
            aria-hidden="true"
            className="mt-1 border-t border-dashed border-rs-gold/60"
            style={{ marginLeft: AXIS_PX + 4 }}
          />
          <div role="group" aria-label={t('board.bonus.row')} className="grid gap-1" style={grid}>
            <span className="self-center text-center text-xs text-rs-gold" aria-hidden="true">
              ★
            </span>
            {bonusTiles.map(renderCell)}
          </div>
        </>
      )}
      <span className="text-[11px] text-rs-muted">{t('board.miniMap.legend')}</span>
    </section>
  )
}
