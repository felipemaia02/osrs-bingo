import type { BadgeTone } from '../../components/ui/Badge'
import type { TileTier } from './types'

/** Badge tone per difficulty, shared by the grid, list and tile details. */
export const TIER_TONE: Record<TileTier, BadgeTone> = {
  Low: 'success',
  Mid: 'gold',
  High: 'danger',
  Raid: 'raid',
  MegaRare: 'megarare',
}
