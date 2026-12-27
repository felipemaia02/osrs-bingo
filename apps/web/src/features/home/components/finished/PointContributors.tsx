import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { TierBadge } from '../../../profiles/components/TierBadge'
import type { PodiumContributor, PodiumTeam } from '../../../scoring/types'
import { Face } from './Face'
import { PlayerFilters } from './PlayerFilters'
import { NO_FILTER, matchesFilter } from './playerFilter'
import { ResultPanel } from './ResultPanel'
import { TeamIcon, TeamLogo } from './TeamIcon'

const PERCENT = 100
const TOP_PLACES = 3
const CELL = 'border-b border-rs-border/45 px-2 py-1.5 align-middle md:px-3'
const HEAD =
  'whitespace-nowrap border-b border-rs-border bg-rs-inset px-2 py-2 text-left text-xs font-semibold text-rs-muted md:px-3'

function useFormats() {
  const { i18n } = useTranslation()
  return {
    points: new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2 }),
    share: new Intl.NumberFormat(i18n.language, { style: 'percent', maximumFractionDigits: 1 }),
  }
}

/** The best player of each podium team. */
function TopContributors({
  eventId,
  teams,
  contributors,
}: {
  eventId: string
  teams: PodiumTeam[]
  contributors: PodiumContributor[]
}) {
  const { t } = useTranslation()
  const { points } = useFormats()
  const tops = teams.flatMap((team) => {
    const player = contributors.find((row) => row.team_id === team.team_id && row.contribution > 0)
    return player ? [{ team, player }] : []
  })
  return (
    <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-3">
      {tops.map(({ team, player }) => (
        <li
          key={team.team_id}
          className="flex min-w-0 items-end gap-3 rounded border border-t-4 border-rs-border bg-rs-inset px-3.5 py-2.5"
          style={team.team_color ? { borderTopColor: team.team_color } : undefined}
        >
          <Face
            eventId={eventId}
            playerId={player.player_id}
            version={player.character_version}
            className="h-[84px] w-16"
          />
          <span className="flex min-w-0 flex-col">
            <span className="flex items-center gap-1.5 text-xs text-rs-muted">
              <TeamLogo teamName={team.team_name} />
              <span className="min-w-0 break-words">
                {t('podium.contributors.top', { team: team.team_name })}
              </span>
            </span>
            <strong className="break-words text-lg leading-tight">{player.display_name}</strong>
            <span className="font-display text-2xl text-rs-gold-bright">
              {points.format(player.contribution)}{' '}
              <span className="font-sans text-sm text-rs-muted">{t('podium.points')}</span>
            </span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** Each podium team player's share of the points, from the ranking's contribution (127). */
export function PointContributors({
  eventId,
  teams,
  contributors,
}: {
  eventId: string
  teams: PodiumTeam[]
  contributors: PodiumContributor[]
}) {
  const { t } = useTranslation()
  const { points, share } = useFormats()
  const [filter, setFilter] = useState(NO_FILTER)
  const teamOf = useMemo(() => new Map(teams.map((team) => [team.team_id, team])), [teams])
  const shown = contributors.filter((row) =>
    matchesFilter({ team: row.team_id, tier: row.tier, name: row.display_name }, filter),
  )
  const best = contributors[0]?.contribution ?? 0
  return (
    <ResultPanel title={t('podium.tabs.contributors')} description={t('podium.contributors.hint')}>
      <TopContributors eventId={eventId} teams={teams} contributors={contributors} />
      <PlayerFilters
        teams={teams.map((team) => ({ value: team.team_id, label: team.team_name }))}
        filter={filter}
        count={shown.length}
        onChange={setFilter}
      />
      {shown.length ? (
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th className={`${HEAD} w-10 text-center`}>#</th>
              <th className={HEAD}>{t('ranking.player')}</th>
              <th className={`${HEAD} max-md:hidden`}>{t('podium.contributors.type')}</th>
              <th className={`${HEAD} w-1/3 max-md:hidden`}>
                {t('podium.contributors.contribution')}
              </th>
              <th className={`${HEAD} text-right`}>{t('podium.contributors.points')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row, index) => {
              const team = teamOf.get(row.team_id)
              return (
                <tr key={row.player_id}>
                  <td
                    className={`${CELL} text-center font-display text-lg ${
                      index < TOP_PLACES ? 'text-rs-gold-bright' : 'text-rs-muted'
                    }`}
                  >
                    {index + 1}
                  </td>
                  <td className={CELL}>
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Face
                        eventId={eventId}
                        playerId={row.player_id}
                        version={row.character_version}
                        className="h-12 w-10"
                      />
                      <span className="flex min-w-0 flex-col">
                        <strong className="[overflow-wrap:anywhere]">{row.display_name}</strong>
                        {team && (
                          <span className="flex items-center gap-1.5 text-xs text-rs-muted">
                            <TeamIcon team={team} />
                            {team.team_name}
                          </span>
                        )}
                      </span>
                    </span>
                  </td>
                  <td className={`${CELL} max-md:hidden`}>
                    {row.tier && <TierBadge tier={row.tier} />}
                  </td>
                  <td className={`${CELL} max-md:hidden`}>
                    <span
                      aria-hidden="true"
                      className="block h-3 overflow-hidden rounded-full border border-rs-border bg-rs-canvas"
                    >
                      <span
                        className="block h-full bg-rs-gold"
                        style={{
                          width: `${best > 0 ? (row.contribution / best) * PERCENT : 0}%`,
                          backgroundColor: team?.team_color ?? undefined,
                        }}
                      />
                    </span>
                  </td>
                  <td className={`${CELL} whitespace-nowrap text-right tabular-nums`}>
                    <strong className="block font-display text-lg leading-tight text-rs-gold-bright">
                      {points.format(row.contribution)}
                    </strong>
                    <span className="text-xs text-rs-muted">
                      {t('podium.contributors.share', { share: share.format(row.team_share) })}
                    </span>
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
      <span className="text-xs text-rs-muted">{t('podium.contributors.note')}</span>
    </ResultPanel>
  )
}
