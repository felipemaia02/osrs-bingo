import SyncOutlinedIcon from '@mui/icons-material/SyncOutlined'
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
  const { when } = useSubmissionTime()
  return (
    <section
      role="alert"
      className="flex flex-col gap-2.5 rounded border border-rs-info bg-rs-info-bg px-3.5 py-3 text-[13px] text-rs-info-banner-text"
    >
      <p className="m-0 flex gap-2">
        <SyncOutlinedIcon fontSize="small" aria-hidden="true" />
        <span className="flex flex-col gap-1">
          <strong>
            {t('submissions.twin.title', { item: itemName, when: when(twin.submitted_at) })}
          </strong>
          <span>
            {t(
              twin.status === 'accepted'
                ? 'submissions.twin.accepted'
                : twin.screenshot_count > 0
                  ? 'submissions.twin.pending'
                  : 'submissions.twin.noImage',
            )}
          </span>
        </span>
      </p>
      <span className="flex flex-wrap gap-2">
        {onAttach && (
          <Button variant="primary" size="sm" disabled={busy} onClick={onAttach}>
            {t('submissions.twin.attach')}
          </Button>
        )}
        <Button size="sm" disabled={busy} onClick={onSame}>
          {t('submissions.twin.same')}
        </Button>
        <Button size="sm" disabled={busy} onClick={onAnother}>
          {t('submissions.twin.another')}
        </Button>
      </span>
    </section>
  )
}
