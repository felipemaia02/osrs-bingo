import { useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../../components/ui/Button'
import { FIELD_CLASS } from '../../../../components/ui/fieldClass'
import { normalizeSearch } from '../../../../lib/text/search'
import { formatGp } from '../../../infographics/gp'
import type { PlayerGp } from '../../../infographics/types'
import { TeamMarker } from './TeamMarker'

const FIRST_ROWS = 10
const TOP_PLACES = 3
const CELL = 'border-b border-rs-border/45 px-2 py-1.5 align-middle md:px-3'
const HEAD =
  'whitespace-nowrap border-b border-rs-border bg-rs-inset px-2 py-2 text-left text-xs font-semibold text-rs-muted md:px-3'

/** What every player of the event made: the top 10, everyone on click, or a search (130). */
export function PlayerGpTable({ players }: { players: PlayerGp[] }) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const [showAll, setShowAll] = useState(false)
  const [search, setSearch] = useState('')
  // Highest first, so equal amounts share the place of the first of them.
  const placed = useMemo(
    () =>
      players.map((player) => ({
        ...player,
        place: players.findIndex((other) => other.amount === player.amount) + 1,
      })),
    [players],
  )
  const query = normalizeSearch(search)
  const found = placed.filter((player) => normalizeSearch(player.name).includes(query))
  const shown = query || showAll ? found : found.slice(0, FIRST_ROWS)
  const exact = new Intl.NumberFormat(i18n.language)
  return (
    <div className="flex flex-col gap-2.5">
      <label htmlFor={`${id}-search`} className="sr-only">
        {t('podium.contributors.search')}
      </label>
      <input
        id={`${id}-search`}
        type="search"
        value={search}
        placeholder={t('podium.contributors.search')}
        onChange={(change) => setSearch(change.target.value)}
        className={`${FIELD_CLASS} md:max-w-60`}
      />
      {shown.length ? (
        <table id={`${id}-table`} className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={`${HEAD} w-10 text-center`}>#</th>
              <th className={HEAD}>{t('ranking.player')}</th>
              <th className={`${HEAD} max-md:hidden`}>{t('podium.tile.team')}</th>
              <th className={`${HEAD} text-right`}>GP</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((player) => {
              const team = player.team_name && (
                <>
                  <TeamMarker team={player} done />
                  {player.team_name}
                </>
              )
              return (
                <tr key={player.name}>
                  <td
                    className={`${CELL} text-center font-display text-lg ${
                      player.place <= TOP_PLACES ? 'text-rs-gold-bright' : 'text-rs-muted'
                    }`}
                  >
                    {player.place}
                  </td>
                  <td className={CELL}>
                    <strong className="[overflow-wrap:anywhere]">{player.name}</strong>
                    <span className="flex items-center gap-1.5 text-xs text-rs-muted md:hidden">
                      {team}
                    </span>
                  </td>
                  <td className={`${CELL} max-md:hidden`}>
                    <span className="flex items-center gap-1.5 text-rs-muted">{team}</span>
                  </td>
                  <td
                    title={exact.format(player.amount)}
                    className={`${CELL} whitespace-nowrap text-right font-display text-lg text-rs-gold-bright`}
                  >
                    {formatGp(player.amount, i18n.language)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      ) : (
        <p className="m-0 rounded border border-dashed border-rs-border px-3 py-6 text-center text-sm text-rs-muted">
          {t('podium.contributors.none')}
        </p>
      )}
      {!query && players.length > FIRST_ROWS && (
        <Button
          className="self-center max-md:w-full"
          aria-expanded={showAll}
          aria-controls={`${id}-table`}
          onClick={() => setShowAll(!showAll)}
        >
          {showAll
            ? t('podium.playerGp.less', { count: FIRST_ROWS })
            : t('podium.playerGp.all', { count: players.length })}
        </Button>
      )}
    </div>
  )
}
