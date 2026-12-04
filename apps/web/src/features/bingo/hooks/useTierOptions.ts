import { useTranslation } from 'react-i18next'
import type { SegmentOption } from '../../../components/ui/SegmentedControl'
import type { TierFilter } from '../types'

// MegaRare is left out (087): a board has one or two of them, nothing worth filtering for.
export const TIER_FILTERS: TierFilter[] = ['all', 'Low', 'Mid', 'High', 'Raid']

/** All / Easy / Medium / Hard / Raid options for the board's difficulty filter. */
export function useTierOptions(): Array<SegmentOption<TierFilter>> {
  const { t } = useTranslation()
  return TIER_FILTERS.map((value) => ({
    value,
    label: value === 'all' ? t('board.filter.all') : t(`tile.tier.${value}`),
  }))
}
