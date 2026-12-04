import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../../components/ui/Badge'
import { useTileLabel } from '../hooks/useTileLabel'
import { TIER_TONE } from '../tierTone'
import type { Tile, TileMatch } from '../types'
import { CardImage } from '../../../components/ui/CardImage'
import { PreverificationChip } from './PreverificationChip'
import { TileProgressLine } from './TileProgressLine'
import { WorkersChip } from './WorkersChip'

interface TileCardProps {
  tile: Tile
  /** Present while a search or difficulty filter is active. */
  match?: TileMatch
  selected: boolean
  onSelect: (tile: Tile) => void
}

/** Compact grid tile (board-a-desktop `.tile`). Filtering dims or highlights it in place. */
export function TileCard({ tile, match, selected, onSelect }: TileCardProps) {
  const { t } = useTranslation()
  const label = useTileLabel(tile, match)
  const dimmed = match !== undefined && !match.matches
  const highlighted = match !== undefined && match.matches
  const hit = highlighted ? match.matchedDrop : null
  const complete = tile.progress?.complete ?? false

  return (
    <button
      type="button"
      onClick={() => onSelect(tile)}
      aria-label={label}
      aria-pressed={selected}
      data-board-tile
      className={`relative flex min-h-[138px] min-w-0 flex-col gap-1.5 rounded border p-[7px] text-left text-rs-text transition-opacity ${
        complete ? 'bg-rs-success-bg' : 'bg-rs-surface'
      } ${
        highlighted
          ? 'border-rs-gold-bright shadow-[inset_0_0_0_1px_theme(colors.rs.gold-bright)]'
          : complete
            ? 'border-rs-success'
            : tile.bonus
              ? 'border-rs-gold'
              : 'border-rs-border'
      } ${dimmed ? 'opacity-[.38]' : ''} ${selected ? 'outline outline-2 outline-offset-[3px] outline-rs-gold-bright' : ''}`}
    >
      <span className="relative block">
        <CardImage name={tile.name} imageUrl={tile.imageUrl} className="h-14 w-full" />
        <span className="absolute left-1 top-1">
          <Badge tone={TIER_TONE[tile.tier]}>{t(`tile.tier.${tile.tier}`)}</Badge>
        </span>
        {tile.workers && (
          <WorkersChip workers={tile.workers} className="absolute bottom-1 right-1" />
        )}
        {(tile.bonus || tile.preverification) && (
          <span className="absolute right-1 top-1 flex flex-col items-end gap-0.5">
            {tile.bonus && (
              <span
                className="flex size-5 items-center justify-center rounded-[2px] border border-rs-border-strong bg-rs-warning-bg text-[11px] text-rs-gold-bright"
                title={t('board.bonus.card')}
                aria-hidden="true"
              >
                ★
              </span>
            )}
            {tile.preverification && <PreverificationChip state={tile.preverification} />}
          </span>
        )}
      </span>
      <span className="line-clamp-2 min-h-8 text-[13px] font-semibold leading-tight">
        {tile.name}
      </span>
      {hit && (
        <span className="flex items-center gap-0.5 self-start rounded-[2px] bg-rs-gold-bright px-[5px] py-0.5 text-[11px] font-semibold leading-tight text-rs-canvas">
          <SearchOutlinedIcon sx={{ fontSize: 14 }} aria-hidden="true" />
          {hit.name} +{hit.progressWeight}
        </span>
      )}
      {tile.progress && <TileProgressLine progress={tile.progress} />}
      {/* "Complete +N" already says it all; requirement and points stay in the detail (063). */}
      {!complete && (
        <span className="mt-auto flex items-baseline justify-between text-xs">
          <span className="text-rs-muted">
            {tile.perDrop
              ? t('board.perDropShort')
              : t('board.requirementShort', { count: tile.requirement })}
          </span>
          <strong className="text-rs-gold-bright">
            {t(tile.perDrop ? 'board.upToPoints' : 'tile.points', { count: tile.points })}
          </strong>
        </span>
      )}
    </button>
  )
}
