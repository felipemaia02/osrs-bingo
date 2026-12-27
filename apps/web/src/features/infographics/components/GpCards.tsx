import { useTranslation } from 'react-i18next'
import { formatGp } from '../gp'
import type { TeamGp } from '../types'

interface NamedTeam {
  team_id: string
  team_name: string
  team_color: string | null
}

/** What each team made, highest first: on the page and where it is typed (127). */
export function GpCards({
  teams,
  amounts,
  logoUrl,
}: {
  teams: NamedTeam[]
  amounts: TeamGp[]
  /** The address of a team's logo, when it has one (132). */
  logoUrl: (teamId: string) => string | undefined
}) {
  const { i18n } = useTranslation()
  return (
    <ul className="m-0 grid list-none grid-cols-[repeat(auto-fit,minmax(min(100%,180px),1fr))] gap-3 p-0">
      {amounts.map(({ team_id, amount }) => {
        const team = teams.find((candidate) => candidate.team_id === team_id)
        const logo = logoUrl(team_id)
        return (
          team && (
            <li
              key={team_id}
              title={new Intl.NumberFormat(i18n.language).format(amount)}
              className="flex min-w-0 items-center gap-3 rounded border border-t-4 border-rs-border bg-rs-inset px-3.5 py-2.5"
              style={team.team_color ? { borderTopColor: team.team_color } : undefined}
            >
              {logo && <img src={logo} alt="" className="size-16 shrink-0 object-contain" />}
              <span className="flex min-w-0 flex-col self-stretch">
                <strong className="break-words">{team.team_name}</strong>
                <span className="mt-auto font-display text-[28px] font-bold leading-tight text-rs-gold-bright">
                  {formatGp(amount, i18n.language)}
                </span>
              </span>
            </li>
          )
        )
      })}
    </ul>
  )
}
