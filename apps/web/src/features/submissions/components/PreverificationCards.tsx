import SendOutlinedIcon from '@mui/icons-material/SendOutlined'
import { useTranslation } from 'react-i18next'
import { Badge, type BadgeTone } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { CardImage } from '../../../components/ui/CardImage'
import {
  PreverificationSteps,
  type PreverificationStep,
} from '../../bingo/components/PreverificationSteps'
import type { BoardPosition } from '../../boards/types'
import { cardImageUrl } from '../../cards/artwork'
import { useSubmissionTime } from '../hooks/useSubmissionTime'
import { gatedPositions, preverificationStates, preverificationStepOf } from '../preverification'
import type { Submission } from '../types'
import { Screenshot, SubmissionStatusBadge } from './SubmissionParts'

/** Cards that still need the player's action come first. */
const ORDER: Record<PreverificationStep, number> = {
  rejected: 0,
  needed: 1,
  pending: 2,
  accepted: 3,
}

const TONE: Record<PreverificationStep, BadgeTone> = {
  rejected: 'danger',
  needed: 'info',
  pending: 'gold',
  accepted: 'success',
}

interface PreverificationCardsProps {
  positions: BoardPosition[]
  /** The player's own submissions; only the pre-verifications are used. */
  submissions: Submission[]
  canSend: boolean
  onSend: (position: number) => void
}

/**
 * Every card of the board that needs a pre-verification, with the player's state, what the
 * screenshot must show, the steps and a shortcut to send it.
 */
export function PreverificationCards({
  positions,
  submissions,
  canSend,
  onSend,
}: PreverificationCardsProps) {
  const { t } = useTranslation()
  const gates = preverificationStates(submissions)
  const sent = sentByPosition(submissions)
  const cards = gatedPositions(positions)
    .map((item) => ({ item, step: preverificationStepOf(gates.get(item.position)) }))
    .sort((a, b) => ORDER[a.step] - ORDER[b.step] || a.item.position - b.item.position)

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 rounded border border-rs-info bg-rs-info-bg px-3.5 py-2.5 text-[13px] text-rs-info-banner-text">
        {t('preverification.list.intro')}
      </p>
      {!cards.length && (
        <p className="m-0 rounded border border-rs-border bg-rs-surface p-8 text-center text-rs-muted">
          {t('preverification.list.empty')}
        </p>
      )}
      <ul
        className="m-0 flex list-none flex-col gap-3 p-0"
        aria-label={t('preverification.list.label')}
      >
        {cards.map(({ item, step }) => (
          <li
            key={item.position}
            aria-label={item.card.name}
            className="flex flex-col gap-2.5 rounded border border-rs-border bg-rs-surface p-3"
          >
            <div className="flex items-center gap-3">
              <CardImage
                name={item.card.name}
                imageUrl={cardImageUrl(item.card)}
                className="h-11 w-12 shrink-0"
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-semibold">{item.card.name}</span>
                <span className="text-xs text-rs-muted">
                  {item.bonus
                    ? `★ ${t('board.bonus.card')}`
                    : t('submissions.form.positionLabel', { row: item.row, column: item.column })}
                </span>
              </span>
              <Badge tone={TONE[step]}>{t(`preverification.list.state.${step}`)}</Badge>
            </div>
            <p className="m-0 whitespace-pre-line text-[13px]">
              <strong>{t('preverification.whatToShow')}</strong>{' '}
              {item.card.rule_note ?? t('preverification.list.noNote')}
            </p>
            <PreverificationSteps state={step} />
            <SentPreverifications attempts={sent.get(item.position) ?? []} />
            {canSend && (step === 'needed' || step === 'rejected') && (
              <Button
                size="sm"
                variant="primary"
                className="self-start"
                onClick={() => onSend(item.position)}
              >
                <SendOutlinedIcon sx={{ fontSize: 16 }} aria-hidden="true" />
                {t(
                  step === 'rejected' ? 'preverification.list.resend' : 'preverification.list.send',
                )}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The player's pre-verifications per board position, newest first. */
function sentByPosition(submissions: Submission[]): Map<number, Submission[]> {
  const sent = new Map<number, Submission[]>()
  for (const item of submissions) {
    if (item.kind !== 'preverification') continue
    sent.set(item.position, [...(sent.get(item.position) ?? []), item])
  }
  for (const attempts of sent.values()) {
    attempts.sort((a, b) => Date.parse(b.submitted_at) - Date.parse(a.submitted_at))
  }
  return sent
}

/** What the player already sent for this card and what happened to it. */
function SentPreverifications({ attempts }: { attempts: Submission[] }) {
  const { t } = useTranslation()
  const { when } = useSubmissionTime()
  return (
    <div className="flex flex-col gap-1.5 border-t border-rs-border/60 pt-2.5">
      <span className="text-[11px] font-semibold uppercase tracking-[.14em] text-rs-gold">
        {t('preverification.list.sentTitle')}
      </span>
      {attempts.length ? (
        <ul
          className="m-0 flex list-none flex-col gap-2 p-0"
          aria-label={t('preverification.list.sentTitle')}
        >
          {attempts.map((attempt) => (
            <li key={attempt.id} className="flex items-start gap-2.5 text-[13px]">
              <Screenshot submission={attempt} className="size-14 shrink-0" compact />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-1.5">
                  <SubmissionStatusBadge status={attempt.status} />
                  <span className="text-xs text-rs-muted">
                    {t('preverification.list.sentAt', { when: when(attempt.submitted_at) })}
                  </span>
                </span>
                <span>{attemptExplanation(attempt, t, when)}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <span className="text-[13px] text-rs-muted">{t('preverification.list.nothingSent')}</span>
      )}
    </div>
  )
}

function attemptExplanation(
  attempt: Submission,
  t: (key: string, options?: Record<string, string>) => string,
  when: (iso: string) => string,
): string {
  const reviewer = attempt.reviewer_name ?? '—'
  const at = attempt.reviewed_at ? when(attempt.reviewed_at) : ''
  if (attempt.status === 'accepted') {
    return t('preverification.list.attempt.accepted', { name: reviewer, when: at })
  }
  if (attempt.status === 'pending') return t('preverification.list.attempt.pending')
  const reason = attempt.rejection_reason
    ? t(`submissions.reasons.${attempt.rejection_reason}`)
    : '—'
  const note = attempt.rejection_note ? ` (${attempt.rejection_note})` : ''
  return t('preverification.list.attempt.rejected', {
    name: reviewer,
    when: at,
    reason: reason + note,
  })
}
