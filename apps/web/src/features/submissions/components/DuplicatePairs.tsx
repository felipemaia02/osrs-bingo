import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { useSubmissionTime } from '../hooks/useSubmissionTime'
import {
  sentByBothSources,
  strongestDuplicate,
  type DuplicateReason,
  type DuplicateRef,
  type ReviewItem,
} from '../types'
import { Screenshot, SubmissionStatusBadge } from './SubmissionParts'

const TONE: Record<DuplicateReason, string> = {
  same_screenshot: 'border-rs-danger/70 bg-rs-danger-bg',
  same_item: 'border-rs-border-strong bg-rs-warning-bg',
  // 106: only worth a closer look, not a duplicate warning.
  screenshot_sent_before: 'border-rs-info bg-rs-info-bg text-rs-info-banner-text',
}

const TITLE: Record<DuplicateReason, string> = {
  same_screenshot: 'review.duplicate.strongTitle',
  same_item: 'review.duplicate.weakTitle',
  screenshot_sent_before: 'review.duplicate.attentionTitle',
}

const BADGE_TONE = {
  same_screenshot: 'danger',
  same_item: 'danger-outline',
  screenshot_sent_before: 'gold',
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
  const strongest = strongestDuplicate(pairs)
  if (!strongest) return null
  return (
    <section
      aria-label={t(
        strongest === 'screenshot_sent_before'
          ? 'review.duplicate.attentionLabel'
          : 'review.duplicate.title',
      )}
      className={`flex flex-col gap-2 rounded-[3px] border px-3 py-2 text-[13px] ${TONE[strongest]}`}
    >
      <p className="m-0 flex items-start gap-2">
        <WarningAmberOutlinedIcon sx={{ fontSize: 18 }} aria-hidden="true" />
        <strong>
          {strongest === 'same_item' && sentByBothSources(item)
            ? t('review.duplicate.bothSourcesTitle', { item: item.drop_name ?? item.card_name })
            : t(TITLE[strongest])}
        </strong>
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
export function DuplicateBadge({
  reason,
  bothSources = false,
}: {
  reason: DuplicateReason | null | undefined
  /** DropTracker and a manual submission of the same item (107). */
  bothSources?: boolean
}) {
  const { t } = useTranslation()
  if (!reason) return null
  return (
    <Badge tone={BADGE_TONE[reason]}>
      <WarningAmberOutlinedIcon sx={{ fontSize: 13 }} aria-hidden="true" />
      {reason === 'same_item' && bothSources
        ? t('review.duplicate.badge.both_sources')
        : t(`review.duplicate.badge.${reason}`)}
    </Badge>
  )
}
