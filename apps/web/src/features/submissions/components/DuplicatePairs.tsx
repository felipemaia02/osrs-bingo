import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { useSubmissionTime } from '../hooks/useSubmissionTime'
import type { DuplicateReason, DuplicateRef, ReviewItem } from '../types'
import { Screenshot, SubmissionStatusBadge } from './SubmissionParts'

const TONE = {
  same_screenshot: 'border-rs-danger/70 bg-rs-danger-bg',
  same_item: 'border-rs-border-strong bg-rs-warning-bg',
} as const

interface DuplicatePairsProps {
  item: ReviewItem
  /** Shown only while the submission can still be rejected. */
  onRejectAsDuplicate?: () => void
  busy: boolean
}

/**
 * Feature 099: names the submission(s) this one probably repeats, why, and lets the reviewer
 * compare the screenshots side by side, instead of a generic "possible duplicate" warning.
 */
export function DuplicatePairs({ item, onRejectAsDuplicate, busy }: DuplicatePairsProps) {
  const { t } = useTranslation()
  const { when } = useSubmissionTime()
  const pairs = item.duplicates ?? []
  if (!pairs.length) return null
  const strong = pairs.some((pair) => pair.reason === 'same_screenshot')
  return (
    <section
      aria-label={t('review.duplicate.title')}
      className={`flex flex-col gap-2 rounded-[3px] border px-3 py-2 text-[13px] ${TONE[strong ? 'same_screenshot' : 'same_item']}`}
    >
      <p className="m-0 flex items-start gap-2">
        <WarningAmberOutlinedIcon sx={{ fontSize: 18 }} aria-hidden="true" />
        <strong>{t(strong ? 'review.duplicate.strongTitle' : 'review.duplicate.weakTitle')}</strong>
      </p>
      <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
        {pairs.map((pair) => (
          <DuplicatePair key={pair.id} item={item} pair={pair} when={when} />
        ))}
      </ul>
      {onRejectAsDuplicate && (
        <Button
          size="sm"
          variant="danger"
          className="self-start"
          disabled={busy}
          onClick={onRejectAsDuplicate}
        >
          {t('review.duplicate.reject')}
        </Button>
      )}
    </section>
  )
}

function DuplicatePair({
  item,
  pair,
  when,
}: {
  item: ReviewItem
  pair: DuplicateRef
  when: (iso: string) => string
}) {
  const { t } = useTranslation()
  return (
    <li className="flex items-center gap-2.5">
      <Screenshot
        submission={{
          ...item,
          id: pair.id,
          source: pair.source,
          has_screenshot: pair.screenshot_count > 0,
          screenshot_count: pair.screenshot_count,
        }}
        className="size-14 shrink-0"
        compact
        title={`${pair.drop_name ?? item.card_name} · ${pair.player_name}`}
      />
      <span className="flex min-w-0 flex-1 flex-col">
        <span>
          {t(`review.duplicate.pair.${pair.source}`, {
            player: pair.player_name,
            when: when(pair.submitted_at),
          })}
        </span>
        <span className="text-xs">{t(`review.duplicate.why.${pair.reason}`)}</span>
      </span>
      <SubmissionStatusBadge status={pair.status} />
    </li>
  )
}

/** An identical screenshot is near-certain; the same item within an hour only maybe (099). */
export function DuplicateBadge({ reason }: { reason: DuplicateReason | null | undefined }) {
  const { t } = useTranslation()
  if (!reason) return null
  return (
    <Badge tone={reason === 'same_screenshot' ? 'danger' : 'danger-outline'}>
      <WarningAmberOutlinedIcon sx={{ fontSize: 13 }} aria-hidden="true" />
      {t(`review.duplicate.badge.${reason}`)}
    </Badge>
  )
}
