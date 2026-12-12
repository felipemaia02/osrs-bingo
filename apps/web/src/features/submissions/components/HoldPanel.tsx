import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { FIELD_CLASS } from '../../../components/ui/fieldClass'
import type { HoldPayload } from '../types'

export const HOLD_NOTE_MAX_LENGTH = 500

interface HoldPanelProps {
  confirmLabel: ReactNode
  busy: boolean
  onConfirm: (payload: HoldPayload) => void
  onCancel: () => void
}

/** Feature 119: an optional note on why the submission waits, in place of the actions. */
export function HoldPanel({ confirmLabel, busy, onConfirm, onCancel }: HoldPanelProps) {
  const { t } = useTranslation()
  const [note, setNote] = useState('')

  function confirm() {
    if (!busy) onConfirm({ note: note.trim() || null })
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault()
      onCancel()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      confirm()
    }
  }

  return (
    <div
      data-reason-panel
      onKeyDown={onKeyDown}
      className="flex flex-col gap-2 rounded-[3px] border border-rs-info bg-rs-inset p-3"
    >
      <label className="flex flex-col gap-1 text-[13px] font-semibold">
        {t('review.hold.noteLabel')}
        <input
          value={note}
          maxLength={HOLD_NOTE_MAX_LENGTH}
          autoFocus
          placeholder={t('review.hold.notePlaceholder')}
          onChange={(change) => setNote(change.target.value)}
          className={`${FIELD_CLASS} font-normal`}
        />
      </label>
      <span className="text-xs text-rs-muted">{t('review.hold.hint')}</span>
      <span className="flex flex-wrap gap-2">
        <Button variant="primary" disabled={busy} onClick={confirm}>
          {confirmLabel}
        </Button>
        <Button onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </span>
    </div>
  )
}
