import { useMemo, useState, type CSSProperties } from 'react'
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../../../components/ui/Badge'
import { CardImage } from '../../../../components/ui/CardImage'
import { boardToTiles } from '../../../bingo/boardTiles'
import { TIER_TONE } from '../../../bingo/tierTone'
import type { Tile } from '../../../bingo/types'
import { usePublicBoard } from '../../../boards/hooks/useBoards'
import type { TileInfographic } from '../../../infographics/types'
import type { PodiumTeam } from '../../../scoring/types'
import { FinishedTileModal } from './FinishedTileModal'
import { TeamLogo } from './TeamIcon'
import { TeamMarker } from './TeamMarker'
import { completedBy } from './results'

function BoardTile({
  tile,
  teams,
  illustrated,
  onOpen,
}: {
  tile: Tile
  teams: PodiumTeam[]
  /** Some team has an infographic on it (feature 126). */
  illustrated: boolean
  onOpen: () => void
}) {
  const { t } = useTranslation()
  const done = completedBy(teams, tile.position)
  const result = done.length
    ? t('podium.board.doneBy', { teams: done.map((team) => team.team_name).join(', ') })
    : t('podium.board.doneByNobody')
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-haspopup="dialog"
      aria-label={`${tile.name}, ${t(`tile.tier.${tile.tier}`)}, ${t('tile.points', { count: tile.points })}. ${result}${illustrated ? `. ${t('podium.board.illustrated')}` : ''}`}
      className={`relative flex min-w-0 flex-col gap-1 rounded border p-[3px] text-left text-rs-text hover:border-rs-gold-bright md:gap-1.5 md:p-[7px] ${
        done.length ? 'bg-rs-success-bg' : 'bg-rs-inset'
      } ${tile.bonus ? 'border-rs-gold' : done.length ? 'border-rs-success' : 'border-rs-border'}`}
    >
      <CardImage name={tile.name} imageUrl={tile.imageUrl} className="h-9 w-full md:h-20" />
      <span className="absolute left-1.5 top-1.5 max-md:hidden">
        <Badge tone={TIER_TONE[tile.tier]}>{t(`tile.tier.${tile.tier}`)}</Badge>
      </span>
      {illustrated && (
        <span className="absolute right-1 top-1 flex rounded-[3px] bg-rs-canvas/80 p-0.5 text-rs-gold-bright md:right-1.5 md:top-1.5">
          <ImageOutlinedIcon className="!text-[12px] md:!text-[18px]" aria-hidden="true" />
        </span>
      )}
      <span className="line-clamp-2 break-words text-[10px] font-semibold leading-tight md:min-h-8 md:text-[13px]">
        {tile.name}
      </span>
      <span className="mt-auto flex items-center justify-center gap-1 md:justify-between">
        <span className="text-xs text-rs-muted max-md:hidden">
          {t('tile.points', { count: tile.points })}
        </span>
        <span className="flex flex-wrap gap-0.5 md:gap-1">
          {teams.map((team) => (
            <TeamMarker key={team.team_id} team={team} done={done.includes(team)} />
          ))}
        </span>
      </span>
    </button>
  )
}

/** The whole board with what each podium team completed; a tile opens its details (125). */
export function FinishedBoard({
  eventId,
  teams,
  infographics,
}: {
  eventId: string
  teams: PodiumTeam[]
  infographics: TileInfographic[]
}) {
  const { t } = useTranslation()
  const board = usePublicBoard(eventId)
  const [openPosition, setOpenPosition] = useState<number | null>(null)
  // Grid first, then the bonus row: also the order of the previous / next buttons.
  const tiles = useMemo(
    () =>
      board.data
        ? boardToTiles(board.data).sort(
            (a, b) => Number(a.bonus) - Number(b.bonus) || a.position - b.position,
          )
        : [],
    [board.data],
  )
  if (board.isError)
    return (
      <p role="alert" className="m-0 text-sm">
        {t('common.apiError')}
      </p>
    )
  if (!board.data) return null
  const columns: CSSProperties = {
    gridTemplateColumns: `repeat(${board.data.columns}, minmax(0, 1fr))`,
  }
  const grid = (items: Tile[]) =>
    items.map((tile) => (
      <BoardTile
        key={tile.position}
        tile={tile}
        teams={teams}
        illustrated={infographics.some((item) => item.position === tile.position)}
        onOpen={() => setOpenPosition(tile.position)}
      />
    ))
  const bonus = tiles.filter((tile) => tile.bonus)
  const openIndex = tiles.findIndex((tile) => tile.position === openPosition)
  return (
    <section aria-labelledby="finished-board" className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h3 id="finished-board" className="m-0 font-display text-xl text-rs-gold-bright">
          {t('podium.board.title')}
        </h3>
        <span className="text-[13px] text-rs-muted">{t('podium.board.hint')}</span>
      </div>
      <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1.5 p-0 text-[13px] text-rs-muted">
        {teams.map((team) => (
          <li key={team.team_id} className="flex items-center gap-1.5">
            <TeamMarker team={team} done />
            <TeamLogo teamName={team.team_name} />
            {t('podium.board.legendDone', { team: team.team_name })}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="size-2 rounded-full border-2 border-rs-border-strong md:size-3"
          />
          {t('podium.board.legendMissing')}
        </li>
      </ul>
      <div className="grid gap-1 md:gap-2" style={columns}>
        {grid(tiles.filter((tile) => !tile.bonus))}
      </div>
      {bonus.length > 0 && (
        <div
          role="group"
          aria-label={t('board.bonus.row')}
          className="flex flex-col gap-2 border-t border-dashed border-rs-gold/60 pt-2.5"
        >
          <span className="text-[13px] text-rs-muted">{t('podium.board.bonusRow')}</span>
          <div className="grid gap-1 md:gap-2" style={columns}>
            {grid(bonus)}
          </div>
        </div>
      )}
      {openIndex >= 0 && (
        <FinishedTileModal
          eventId={eventId}
          infographics={infographics}
          tile={tiles[openIndex]}
          teams={teams}
          onStep={(step) =>
            setOpenPosition(tiles[(openIndex + step + tiles.length) % tiles.length].position)
          }
          onClose={() => setOpenPosition(null)}
        />
      )}
    </section>
  )
}
