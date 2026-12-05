import { useTranslation } from 'react-i18next'
import type { AcceptedDrop } from '../types'

/** A drop's name for players, with its exact quantity when it has one ("Soaked page × 25 (exact)",
 * feature 090). */
export function useDropLabel(): (drop: Pick<AcceptedDrop, 'name' | 'exact_quantity'>) => string {
  const { t } = useTranslation()
  return (drop) =>
    drop.exact_quantity
      ? t('cards.drops.exactLabel', { name: drop.name, count: drop.exact_quantity })
      : drop.name
}
