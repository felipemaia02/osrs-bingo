import { useMemo, type ReactNode } from 'react'
import type { Podium } from '../../../scoring/types'
import { useResultImages } from './imageSource'
import { TeamLogosContext } from './teamLogos'

/** Gives the whole results page the logo of each podium team (133). */
export function ResultLogos({ podium, children }: { podium: Podium; children: ReactNode }) {
  const { imageUrl } = useResultImages(podium.event_id)
  const urls = podium.teams.flatMap((team) => {
    const logo = podium.logos.find((item) => item.team_id === team.team_id)
    return logo ? [[team.team_name, imageUrl(logo)] as const] : []
  })
  // The same map while the addresses don't change, so its readers don't render again.
  const key = JSON.stringify(urls)
  const logos = useMemo(() => new Map(JSON.parse(key) as [string, string][]), [key])
  return <TeamLogosContext.Provider value={logos}>{children}</TeamLogosContext.Provider>
}
