import { normalizeSearch } from '../../../../lib/text/search'
import type { ProgressionTier } from '../../../profiles/tier'

export const ALL = 'all'

export interface PlayerFilter {
  team: string
  tier: ProgressionTier | typeof ALL
  search: string
}

export const NO_FILTER: PlayerFilter = { team: ALL, tier: ALL, search: '' }

export function matchesFilter(
  player: { team: string | null; tier: ProgressionTier | null; name: string },
  filter: PlayerFilter,
): boolean {
  return (
    (filter.team === ALL || player.team === filter.team) &&
    (filter.tier === ALL || player.tier === filter.tier) &&
    normalizeSearch(player.name).includes(normalizeSearch(filter.search))
  )
}
