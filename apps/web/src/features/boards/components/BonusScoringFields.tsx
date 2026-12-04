import { useTranslation } from 'react-i18next'
import type { BonusScoring, BonusScoringMode } from '../types'

const BONUS_CAP_MIN = 1
const BONUS_CAP_MAX = 1000
const MODES: BonusScoringMode[] = ['completion', 'per_drop']

interface BonusScoringFieldsProps {
  scoring: BonusScoring
  onChange: (scoring: BonusScoring) => void
}

/** How the bonus row scores (feature 087): the card's points once complete, or every drop
 * up to a cap per card. */
export function BonusScoringFields({ scoring, onChange }: BonusScoringFieldsProps) {
  const { t } = useTranslation()
  const inputClass =
    'min-h-11 rounded-[3px] border border-rs-border bg-rs-inset px-2 text-base text-rs-text md:min-h-[38px] md:text-sm'
  return (
    <div className="flex flex-wrap items-center gap-3 text-[13px] text-rs-muted">
      <label className="flex items-center gap-2">
        {t('boards.bonusScoring.label')}
        <select
          value={scoring.mode}
          onChange={(change) =>
            onChange({ ...scoring, mode: change.target.value as BonusScoringMode })
          }
          className={inputClass}
        >
          {MODES.map((mode) => (
            <option key={mode} value={mode}>
              {t(`boards.bonusScoring.${mode}`)}
            </option>
          ))}
        </select>
      </label>
      {scoring.mode === 'per_drop' && (
        <label className="flex items-center gap-2">
          {t('boards.bonusScoring.cap')}
          <input
            type="number"
            inputMode="numeric"
            min={BONUS_CAP_MIN}
            max={BONUS_CAP_MAX}
            step={1}
            value={scoring.cap}
            onChange={(change) => onChange({ ...scoring, cap: Number(change.target.value) })}
            className={`${inputClass} w-20`}
          />
        </label>
      )}
    </div>
  )
}
