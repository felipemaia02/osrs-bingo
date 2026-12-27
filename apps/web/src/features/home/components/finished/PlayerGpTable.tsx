import { useId, useMemo, useState } from 'react'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../../components/ui/Button'
import { formatGp } from '../../../infographics/gp'
import type { PlayerGp, PlayerGpItem } from '../../../infographics/types'
import { ItemIcon } from '../../../cards/components/ItemPicker'
import type { PodiumTeam } from '../../../scoring/types'
import { TierBadge } from '../../../profiles/components/TierBadge'
import { Face } from './Face'
import { PlayerFilters } from './PlayerFilters'
import { NO_FILTER, matchesFilter } from './playerFilter'
import { TeamMarker } from './TeamMarker'

const FIRST_ROWS = 10
const TOP_PLACES = 3
const TOP_ITEMS = 3
const CELL = 'border-b border-rs-border/45 px-2 py-1.5 align-middle md:px-3'
const HEAD =
  'whitespace-nowrap border-b border-rs-border bg-rs-inset px-2 py-2 text-left text-xs font-semibold text-rs-muted md:px-3'

/** A player's most valuable drops, or all of them in an open row (131). */
function Drops({
  items,
  open,
  onToggle,
  className,
}: {
  items: PlayerGpItem[]
  open: boolean
  onToggle: () => void
  className: string
}) {
  const { t, i18n } = useTranslation()
  const listId = useId()
  if (!items.length) return null
  return (
    <div className={className}>
      <ul id={listId} className="m-0 grid list-none gap-x-4 gap-y-1.5 p-0 md:grid-cols-3">
        {(open ? items : items.slice(0, TOP_ITEMS)).map((item, index) => (
          <li key={index} className="flex min-w-0 items-center gap-2 text-[13px]">
            <ItemIcon url={item.icon_url} name={item.name} />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="[overflow-wrap:anywhere]">
                {item.name}
                {item.quantity > 1 && (
                  <strong className="whitespace-nowrap text-rs-gold-bright">
                    {' '}
                    x{item.quantity}
                  </strong>
                )}
              </span>
              <span className="text-xs text-rs-muted">{formatGp(item.amount, i18n.language)}</span>
            </span>
          </li>
        ))}
      </ul>
      {items.length > TOP_ITEMS && (
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={onToggle}
          className="mt-1 inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-rs-gold hover:text-rs-gold-bright max-md:min-h-11"
        >
          <ExpandMoreIcon
            fontSize="small"
            aria-hidden="true"
            className={open ? 'rotate-180' : undefined}
          />
          {open
            ? t('podium.playerGp.lessItems', { count: TOP_ITEMS })
            : t('podium.playerGp.allItems', { count: items.length })}
        </button>
      )}
    </div>
  )
}

function PlayerRow({
  eventId,
  player,
  place,
  hasItems,
}: {
  eventId: string
  player: PlayerGp
  place: number
  hasItems: boolean
}) {
  const { i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const drops = { items: player.items, open, onToggle: () => setOpen(!open) }
  return (
    <tr>
      <td
        className={`${CELL} text-center font-display text-lg ${
          place <= TOP_PLACES ? 'text-rs-gold-bright' : 'text-rs-muted'
        }`}
      >
        {place}
      </td>
      <td className={CELL}>
        <span className="flex min-w-0 items-center gap-2.5">
          <Face
            eventId={eventId}
            playerId={player.player_id}
            version={player.character_version}
            className="h-12 w-10"
          />
          <span className="flex min-w-0 flex-col">
            <strong className="[overflow-wrap:anywhere]">{player.name}</strong>
            <span className="flex flex-wrap items-center gap-1.5 text-xs text-rs-muted">
              {player.team_name && (
                <span className="flex items-center gap-1.5">
                  <TeamMarker team={player} done />
                  {player.team_name}
                </span>
              )}
              {player.tier && <TierBadge tier={player.tier} />}
            </span>
          </span>
        </span>
        <Drops {...drops} className="mt-2 md:hidden" />
      </td>
      <td
        title={new Intl.NumberFormat(i18n.language).format(player.amount)}
        className={`${CELL} whitespace-nowrap text-right font-display text-lg text-rs-gold-bright`}
      >
        {formatGp(player.amount, i18n.language)}
      </td>
      {hasItems && (
        <td className={`${CELL} max-md:hidden md:pl-8`}>
          <Drops {...drops} className="" />
        </td>
      )}
    </tr>
  )
}

/** What every player of the event made: the top 10, everyone on click, or a search (130-132). */
export function PlayerGpTable({
  eventId,
  teams,
  players,
}: {
  eventId: string
  teams: PodiumTeam[]
  players: PlayerGp[]
}) {
  const { t } = useTranslation()
  const id = useId()
  const [showAll, setShowAll] = useState(false)
  const [filter, setFilter] = useState(NO_FILTER)
  // Highest first, so equal amounts share the place of the first of them.
  const placed = useMemo(
    () =>
      players.map((player) => ({
        ...player,
        place: players.findIndex((other) => other.amount === player.amount) + 1,
      })),
    [players],
  )
  const hasItems = players.some((player) => player.items.length > 0)
  // Team names don't repeat in an event. The podium's come first, in its order.
  const teamOptions = useMemo(() => {
    const present = new Set(players.flatMap((player) => player.team_name ?? []))
    const podium = teams.map((team) => team.team_name).filter((name) => present.has(name))
    return [...new Set([...podium, ...present])].map((name) => ({ value: name, label: name }))
  }, [players, teams])
  const found = placed.filter((player) =>
    matchesFilter({ team: player.team_name, tier: player.tier, name: player.name }, filter),
  )
  const searching = Boolean(filter.search.trim())
  const shown = searching || showAll ? found : found.slice(0, FIRST_ROWS)
  return (
    <div className="flex flex-col gap-2.5">
      <PlayerFilters
        teams={teamOptions}
        hasTiers={players.some((player) => player.tier)}
        filter={filter}
        count={found.length}
        onChange={setFilter}
      />
      {shown.length ? (
        <table id={`${id}-table`} className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={`${HEAD} w-10 text-center`}>#</th>
              <th className={HEAD}>{t('ranking.player')}</th>
              <th className={`${HEAD} text-right`}>GP</th>
              {hasItems && (
                <th className={`${HEAD} max-md:hidden md:pl-8`}>{t('podium.playerGp.items')}</th>
              )}
            </tr>
          </thead>
          <tbody>
            {shown.map((player) => (
              <PlayerRow
                key={player.name}
                eventId={eventId}
                player={player}
                place={player.place}
                hasItems={hasItems}
              />
            ))}
          </tbody>
        </table>
      ) : (
        <p className="m-0 rounded border border-dashed border-rs-border px-3 py-6 text-center text-sm text-rs-muted">
          {t('podium.contributors.none')}
        </p>
      )}
      {!searching && found.length > FIRST_ROWS && (
        <Button
          className="self-center max-md:w-full"
          aria-expanded={showAll}
          aria-controls={`${id}-table`}
          onClick={() => setShowAll(!showAll)}
        >
          {showAll
            ? t('podium.playerGp.less', { count: FIRST_ROWS })
            : t('podium.playerGp.all', { count: found.length })}
        </Button>
      )}
    </div>
  )
}
