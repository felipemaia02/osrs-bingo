import { useTranslation } from 'react-i18next'
import type { Submission } from '../types'

/** "Skeletal Visage · Vorkath" or "Pre-verification · Theatre of Blood". */
export function useSubmissionTitle(): (submission: Submission) => string {
  const { t } = useTranslation()
  return (submission) =>
    submission.kind === 'preverification'
      ? t('submissions.preverificationTitle', { card: submission.card_name })
      : `${submission.drop_name}${quantityLabel(submission.quantity)} · ${submission.card_name}`
}

/** " × 2" when one submission carries several items (feature 105); empty for one. */
export function quantityLabel(quantity: number | undefined): string {
  return quantity && quantity > 1 ? ` × ${quantity}` : ''
}

/** Progress a submission adds: the item's weight for every unit (105). */
export function progressOf(
  weight: number | null | undefined,
  quantity: number | undefined,
): number {
  return (weight ?? 0) * Math.max(1, quantity ?? 1)
}
