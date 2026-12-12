import SyncOutlinedIcon from '@mui/icons-material/SyncOutlined'
import { useState } from 'react'
import CheckOutlinedIcon from '@mui/icons-material/CheckOutlined'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined'
import PauseCircleOutlineOutlinedIcon from '@mui/icons-material/PauseCircleOutlineOutlined'
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined'
import { useTranslation } from 'react-i18next'
import { LoadingImage } from '../../../components/ui/LoadingImage'
import { Badge, type BadgeTone } from '../../../components/ui/Badge'
import { screenshotUrls } from '../api/submissionsApi'
import { useSubmissionTitle } from '../hooks/useSubmissionTitle'
import { ScreenshotViewer } from './ScreenshotViewer'
import type { Submission, SubmissionStatus } from '../types'

const STATUS_TONE: Record<SubmissionStatus, BadgeTone> = {
  pending: 'gold',
  accepted: 'success',
  rejected: 'danger',
}
const STATUS_ICON = {
  pending: ScheduleOutlinedIcon,
  accepted: CheckOutlinedIcon,
  rejected: CloseOutlinedIcon,
} as const

export function SubmissionStatusBadge({ status }: { status: SubmissionStatus }) {
  const { t } = useTranslation()
  const Icon = STATUS_ICON[status]
  return (
    <Badge tone={STATUS_TONE[status]}>
      <Icon sx={{ fontSize: 13 }} aria-hidden="true" />
      {t(`submissions.status.${status}`)}
    </Badge>
  )
}

/** A pending submission reviewers put on hold (feature 119). */
export function HoldBadge() {
  const { t } = useTranslation()
  return (
    <Badge tone="info">
      <PauseCircleOutlineOutlinedIcon sx={{ fontSize: 13 }} aria-hidden="true" />
      {t('submissions.status.on_hold')}
    </Badge>
  )
}

/** Marks drops that came from DropTracker instead of a manual screenshot (feature 030). */
export function SourceBadge({ submission }: { submission: Submission }) {
  const { t } = useTranslation()
  if (submission.droptracker_confirmed_at) {
    return (
      <Badge tone="success">
        <SyncOutlinedIcon sx={{ fontSize: 13 }} aria-hidden="true" />
        {t('submissions.source.manualAndDroptracker')}
      </Badge>
    )
  }
  if (submission.source !== 'droptracker') return null
  return (
    <Badge tone="info">
      <SyncOutlinedIcon sx={{ fontSize: 13 }} aria-hidden="true" />
      {t('submissions.source.droptracker')}
    </Badge>
  )
}

/** The screenshot from the API (owner or administrator only); opens the original on click. */
export function Screenshot({
  submission,
  className,
  compact = false,
  title,
}: {
  submission: Submission
  className: string
  /** Small thumbnails (tile history): icon only, the text goes to the tooltip. */
  compact?: boolean
  /** Viewer title; defaults to the submission's item and card. */
  title?: string
}) {
  const { t } = useTranslation()
  const submissionTitle = useSubmissionTitle()
  const [failed, setFailed] = useState(false)
  const [viewing, setViewing] = useState(false)
  const urls = screenshotUrls(submission)
  if (submission.has_screenshot === false)
    return (
      <span
        title={compact ? t('submissions.noDropTrackerImage') : undefined}
        className={`flex flex-col items-center justify-center gap-1 rounded-[3px] border border-rs-border bg-rs-inset text-xs text-rs-muted ${className}`}
      >
        <ImageOutlinedIcon aria-hidden="true" />
        {compact ? (
          <span className="sr-only">{t('submissions.noDropTrackerImage')}</span>
        ) : (
          t('submissions.noDropTrackerImage')
        )}
      </span>
    )
  return (
    <>
      <button
        type="button"
        onClick={() => setViewing(true)}
        aria-label={t('submissions.openScreenshot')}
        className={`relative flex cursor-zoom-in items-center justify-center overflow-hidden rounded-[3px] border border-rs-border bg-rs-inset hover:border-rs-border-strong ${className}`}
      >
        {failed ? (
          <span
            title={compact ? t('submissions.screenshotUnavailable') : undefined}
            className="flex flex-col items-center gap-1 text-xs text-rs-muted"
          >
            <ImageOutlinedIcon aria-hidden="true" />
            {compact ? (
              <span className="sr-only">{t('submissions.screenshotUnavailable')}</span>
            ) : (
              t('submissions.screenshotUnavailable')
            )}
          </span>
        ) : (
          <LoadingImage
            src={urls[0]}
            alt={t('submissions.screenshotAlt')}
            onFail={() => setFailed(true)}
            className="max-h-full max-w-full object-contain"
          />
        )}
        {urls.length > 1 && (
          <span className="absolute bottom-1 right-1 rounded-[3px] border border-rs-border bg-rs-raised/90 px-1.5 text-[11px] font-semibold text-rs-gold-bright">
            {t('submissions.imagePosition', { current: 1, total: urls.length })}
          </span>
        )}
      </button>
      {viewing && (
        <ScreenshotViewer
          urls={urls}
          title={title ?? submissionTitle(submission)}
          onClose={() => setViewing(false)}
        />
      )}
    </>
  )
}
