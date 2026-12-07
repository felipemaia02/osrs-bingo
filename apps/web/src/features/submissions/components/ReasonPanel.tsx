import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { FIELD_CLASS } from '../../../components/ui/fieldClass'
import { REJECTION_REASONS, type RejectPayload, type RejectionReason } from '../types'

const NOTE_MAX_LENGTH = 280

interface ReasonPanelProps {
  /** Pre-selected reason, e.g. "duplicate" when the submission has a likely pair (099). */
  initial?: RejectionReason | null
  confirmLabel: ReactNode
  busy: boolean
  onConfirm: (payload: RejectPayload) => void
  onCancel: () => void
}

/**
 * Feature 100: the rejection reason appears only after clicking Reject (or Revert), inline in
 * place of the actions. Keys 1–5 choose a reason, Enter confirms, Escape cancels.
 */
export function ReasonPanel({
  initial,
  confirmLabel,
  busy,
  onConfirm,
  onCancel,
}: ReasonPanelProps) {
  const { t } = useTranslation()
  const [reason, setReason] = useState<RejectionReason | null>(initial ?? null)
  const [note, setNote] = useState('')
  const panel = useRef<HTMLDivElement>(null)
  const ready = reason !== null && (reason !== 'other' || note.trim() !== '')

  useEffect(() => {
    panel.current
      ?.querySelector<HTMLButtonElement>('[aria-checked="true"], [role="radio"]')
      ?.focus()
  }, [])

  function confirm() {
    if (ready && !busy) onConfirm({ reason, note: reason === 'other' ? note.trim() : null })
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const typing = (event.target as HTMLElement).tagName === 'INPUT'
    if (event.key === 'Escape') {
      event.preventDefault()
      onCancel()
    } else if (event.key === 'Enter') {
      event.preventDefault()
      confirm()
    } else if (!typing && /^[1-9]$/.test(event.key)) {
      const chosen = REJECTION_REASONS[Number(event.key) - 1]
      if (chosen) {
        event.preventDefault()
        setReason(chosen)
      }
    }
  }

  return (
    <div
      ref={panel}
      data-reason-panel
      onKeyDown={onKeyDown}
      className="flex flex-col gap-2 rounded-[3px] border border-rs-danger/60 bg-rs-inset p-3"
    >
      <span id="reason-panel-label" className="text-[13px] font-semibold">
        {t('review.reasonPanel.title')}{' '}
        <span className="font-normal text-rs-muted">{t('review.reasonPanel.keys')}</span>
      </span>
      <div
        role="radiogroup"
        aria-labelledby="reason-panel-label"
        className="flex flex-wrap gap-1.5"
      >
        {REJECTION_REASONS.map((value, at) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={reason === value}
            onClick={() => setReason(value)}
            className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px] ${
              reason === value
                ? 'border-rs-gold bg-rs-gold text-rs-canvas'
                : 'border-rs-border text-rs-text hover:border-rs-gold'
            }`}
          >
            <kbd className="text-[11px] opacity-70">{at + 1}</kbd>
            {t(`review.reasonChips.${value}`)}
          </button>
        ))}
      </div>
      {reason === 'other' && (
        <label className="flex flex-col gap-1 text-[13px] font-semibold">
          {t('review.otherNote')}
          <input
            value={note}
            maxLength={NOTE_MAX_LENGTH}
            autoFocus
            onChange={(change) => setNote(change.target.value)}
            className={`${FIELD_CLASS} font-normal`}
          />
        </label>
      )}
      <span className="flex flex-wrap gap-2">
        <Button variant="danger" disabled={busy || !ready} onClick={confirm}>
          {confirmLabel}
        </Button>
        <Button onClick={onCancel} disabled={busy}>
          {t('common.cancel')}
        </Button>
      </span>
    </div>
  )
}
