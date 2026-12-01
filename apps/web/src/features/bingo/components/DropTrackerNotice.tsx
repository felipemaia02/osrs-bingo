import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined'
import { useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'

const DISMISSED_KEY = 'droptracker-notice-dismissed'

function readDismissed(): boolean {
  try {
    return localStorage.getItem(DISMISSED_KEY) === '1'
  } catch {
    return false
  }
}

function saveDismissed(): void {
  try {
    localStorage.setItem(DISMISSED_KEY, '1')
  } catch {
    // Without storage the notice just comes back on the next visit.
  }
}

/** Reminds players to set DropTracker's screenshot minimum to 30k gp (feature 083, FR-002). */
export function DropTrackerNotice() {
  const { t } = useTranslation()
  const [dismissed, setDismissed] = useState(readDismissed)
  if (dismissed) return null

  const dismiss = () => {
    saveDismissed()
    setDismissed(true)
  }

  return (
    <section
      aria-label={t('board.droptrackerNotice.title')}
      className="flex items-start gap-2.5 rounded border border-rs-border-strong bg-rs-surface px-3.5 py-3"
    >
      <PhotoCameraOutlinedIcon className="text-rs-gold" aria-hidden="true" />
      <div className="flex min-w-0 flex-1 flex-col">
        <strong className="text-rs-gold-bright">{t('board.droptrackerNotice.title')}</strong>
        <span className="text-[13px] text-rs-muted">
          <Trans
            i18nKey="join.rules.summary.droptracker"
            components={{ b: <strong className="text-rs-text" /> }}
          />
        </span>
      </div>
      <button
        type="button"
        aria-label={t('board.droptrackerNotice.dismiss')}
        onClick={dismiss}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-[3px] border border-transparent text-rs-muted hover:bg-rs-raised hover:text-rs-text md:size-[34px]"
      >
        <CloseOutlinedIcon fontSize="small" aria-hidden="true" />
      </button>
    </section>
  )
}
