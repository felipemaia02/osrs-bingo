import SyncOutlinedIcon from '@mui/icons-material/SyncOutlined'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { useSubmissionTime } from '../hooks/useSubmissionTime'
import type { AutomaticTwin } from '../types'

interface AutomaticTwinPromptProps {
  twin: AutomaticTwin
  itemName: string
  busy: boolean
  /** Only offered while DropTracker's drop is pending and has no image (feature 057). */
  onAttach?: () => void
  onSame: () => void
  onAnother: () => void
}

/**
 * Feature 099: DropTracker already sent this drop. Instead of a second submission that a
 * reviewer has to reject as a duplicate, the player adds the screenshot to it or confirms it's
 * really another drop (two of the same item within an hour happen).
 */
export function AutomaticTwinPrompt({
  twin,
  itemName,
  busy,
  onAttach,
  onSame,
  onAnother,
}: AutomaticTwinPromptProps) {
  const { t } = useTranslation()
  const { when, ago } = useSubmissionTime()
  // Feature 104: sending a second one takes an explicit "I got 2" confirmation.
  const [confirming, setConfirming] = useState(false)
  const state =
    twin.status === 'accepted' ? 'accepted' : twin.screenshot_count > 0 ? 'pending' : 'noImage'
  return (
    <section
      role="alert"
      className="flex flex-col gap-2.5 rounded border border-rs-info bg-rs-info-bg px-3.5 py-3 text-[13px] text-rs-info-banner-text"
    >
      <p className="m-0 flex gap-2">
        <SyncOutlinedIcon fontSize="small" aria-hidden="true" />
        <span className="flex flex-col gap-1">
          <strong>
            {t('submissions.twin.title', {
              item: itemName,
              when: when(twin.submitted_at),
              ago: ago(twin.submitted_at),
            })}
          </strong>
          <span>{t(`submissions.twin.${state}`)}</span>
        </span>
      </p>
      {confirming ? (
        <div className="flex flex-col gap-2 rounded-[3px] border border-rs-border-strong bg-rs-warning-bg px-3 py-2 text-rs-text">
          <strong>{t('submissions.twin.confirm', { item: itemName })}</strong>
          <span className="flex flex-wrap gap-2">
            <Button size="sm" variant="primary" disabled={busy} onClick={onAnother}>
              {t('submissions.twin.confirmYes')}
            </Button>
            <Button size="sm" disabled={busy} onClick={() => setConfirming(false)}>
              {t('submissions.twin.confirmBack')}
            </Button>
          </span>
        </div>
      ) : (
        <span className="flex flex-wrap gap-2">
          {onAttach && (
            <Button variant="primary" disabled={busy} onClick={onAttach}>
              {t('submissions.twin.attach')}
            </Button>
          )}
          <Button variant={onAttach ? 'default' : 'primary'} disabled={busy} onClick={onSame}>
            {t('submissions.twin.same')}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirming(true)}>
            {t('submissions.twin.another', { item: itemName })}
          </Button>
        </span>
      )}
    </section>
  )
}
