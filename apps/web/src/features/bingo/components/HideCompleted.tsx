import VisibilityOff from '@mui/icons-material/VisibilityOff'
import VisibilityOffOutlined from '@mui/icons-material/VisibilityOffOutlined'
import { useTranslation } from 'react-i18next'

/** Feature 118: completed tiles of the own team become blank spaces. */
export interface HideCompletedControl {
  hide: boolean
  onChange: (hide: boolean) => void
  /** Completed tiles hidden right now. */
  hiddenCount: number
}

export function HideCompletedToggle({ control }: { control: HideCompletedControl }) {
  const { t } = useTranslation()
  const Icon = control.hide ? VisibilityOff : VisibilityOffOutlined
  return (
    <label
      className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-[3px] border px-3 text-sm ${
        control.hide
          ? 'border-rs-gold-bright bg-rs-raised text-rs-gold-bright'
          : 'border-rs-border bg-rs-surface text-rs-text hover:border-rs-border-strong'
      }`}
    >
      <input
        type="checkbox"
        checked={control.hide}
        onChange={(event) => control.onChange(event.target.checked)}
        className="sr-only"
      />
      <Icon fontSize="small" aria-hidden="true" />
      {t('board.hideCompleted.label')}
    </label>
  )
}

/** "3 completed tiles hidden", only while some are. */
export function HiddenCompletedNote({ control }: { control: HideCompletedControl }) {
  const { t } = useTranslation()
  if (!control.hide || control.hiddenCount === 0) return null
  return (
    <span className="text-[13px] text-rs-muted">
      {t('board.hideCompleted.hidden', { count: control.hiddenCount })}
    </span>
  )
}

/** The blank space a hidden tile leaves on the grid, so positions never move. */
export function HiddenTileSpace({ compact = false }: { compact?: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`rounded-[3px] border border-dashed border-rs-border/35 ${
        compact ? 'min-h-[48px]' : 'min-h-[138px]'
      }`}
    />
  )
}
