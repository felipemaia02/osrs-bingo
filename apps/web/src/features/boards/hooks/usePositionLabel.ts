import { useTranslation } from 'react-i18next'
import { bonusIndexOf, columnOf, isBonusPosition, rowOf, type BoardShape } from '../draft'

/** "2·5" for grid positions, "Bonus 2" for bonus-row slots (feature 020). */
export function usePositionLabel(shape: BoardShape): (position: number) => string {
  const { t } = useTranslation()
  return (position) =>
    isBonusPosition(position, shape)
      ? t('boards.bonusRow.cell', { slot: bonusIndexOf(position, shape) })
      : `${rowOf(position, shape)}·${columnOf(position, shape)}`
}
