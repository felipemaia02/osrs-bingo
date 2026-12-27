import { useState, type ReactNode } from 'react'
import type { PodiumTeam } from '../../../scoring/types'
import { TeamMarker } from './TeamMarker'
import { useTeamLogo } from './teamLogos'

/** The team's logo; `fallback` when it has none or it can't load. Always beside the team's name. */
export function TeamLogo({
  teamName,
  className = 'size-5',
  fallback = null,
}: {
  teamName: string | null
  className?: string
  fallback?: ReactNode
}) {
  const logo = useTeamLogo(teamName)
  const [failed, setFailed] = useState<string | null>(null)
  if (!logo || failed === logo) return fallback
  return (
    <img
      src={logo}
      alt=""
      onError={() => setFailed(logo)}
      className={`shrink-0 object-contain ${className}`}
    />
  )
}

/** A team's button in a filter: its logo, when it has one, and its name (133). */
export function TeamOption({ teamName }: { teamName: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 align-middle">
      <TeamLogo teamName={teamName} />
      {teamName}
    </span>
  )
}

/** What identifies a team beside its name: the logo or, without one, its coloured dot (133). */
export function TeamIcon({
  team,
  done = true,
}: {
  team: Pick<PodiumTeam, 'team_color'> & { team_name: string | null }
  done?: boolean
}) {
  return <TeamLogo teamName={team.team_name} fallback={<TeamMarker team={team} done={done} />} />
}
