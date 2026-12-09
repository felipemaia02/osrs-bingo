import { useState, type FormEvent } from 'react'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import DeleteOutlineOutlinedIcon from '@mui/icons-material/DeleteOutlineOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { FIELD_CLASS } from '../../../components/ui/fieldClass'
import { useSubmissionTime } from '../../submissions/hooks/useSubmissionTime'
import { adjustmentErrorKey } from '../adjustmentErrors'
import { useAdjustmentActions, useAdjustments } from '../hooks/useScoring'
import type { PlayerContribution } from '../types'

const REASON_MAX_LENGTH = 200
// A decimal amount, written with a dot or a comma: 0.3, 0,3, 2, 1.25.
const PROGRESS_PATTERN = '[0-9]+([.,][0-9]+)?'

/** "0,3" and "0.3" both mean 0.3. */
function parseProgress(text: string): number {
  return Number(text.trim().replace(',', '.'))
}

interface ManualProgressSectionProps {
  eventId: string
  teamId: string
  position: number
  /** The team's players, who can be credited for individual contribution. */
  members: PlayerContribution[]
  /** Only while the event is active. */
  canChange: boolean
}

/** Progress an admin adds to a team's tile by hand, e.g. raid completions (feature 114). */
export function ManualProgressSection({
  eventId,
  teamId,
  position,
  members,
  canChange,
}: ManualProgressSectionProps) {
  const { t } = useTranslation()
  const { when } = useSubmissionTime()
  const adjustments = useAdjustments(eventId, teamId)
  const actions = useAdjustmentActions()
  const [progress, setProgress] = useState('')
  const [playerId, setPlayerId] = useState('')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const busy = actions.add.isPending || actions.remove.isPending
  const onTile = (adjustments.data ?? []).filter((item) => item.position === position)

  async function add(event: FormEvent) {
    event.preventDefault()
    setError(null)
    setFeedback(null)
    const amount = parseProgress(progress)
    if (!(amount > 0)) return setError(t('ranking.adjust.errors.progress'))
    try {
      await actions.add.mutateAsync({
        eventId,
        teamId,
        payload: { position, progress: amount, player_id: playerId || null, reason },
      })
      setProgress('')
      setReason('')
      setFeedback(t('ranking.adjust.added'))
    } catch (failure) {
      setError(t(adjustmentErrorKey(failure)))
    }
  }

  async function remove(adjustmentId: string) {
    setError(null)
    setFeedback(null)
    try {
      await actions.remove.mutateAsync(adjustmentId)
      setFeedback(t('ranking.adjust.removed'))
    } catch (failure) {
      setError(t(adjustmentErrorKey(failure)))
    }
  }

  return (
    <section
      aria-label={t('ranking.adjust.title')}
      className="flex flex-col gap-2 rounded-[3px] border border-rs-border/60 bg-rs-inset px-3 py-2.5 text-[13px]"
    >
      <strong className="text-rs-gold-bright">{t('ranking.adjust.title')}</strong>
      <span className="text-xs text-rs-muted">{t('ranking.adjust.hint')}</span>
      {onTile.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
          {onTile.map((item) => (
            <li key={item.id} className="flex items-start justify-between gap-2">
              <span className="flex min-w-0 flex-col">
                <span>
                  <strong className="text-rs-gold-bright">
                    {t('cards.rules.progress', { count: item.progress })}
                  </strong>{' '}
                  · {item.player_name ?? t('ranking.adjust.nobody')} · {item.reason}
                </span>
                <span className="text-xs text-rs-muted">
                  {t('ranking.adjust.by', {
                    name: item.created_by_name,
                    when: when(item.created_at),
                  })}
                </span>
              </span>
              {canChange && (
                <Button
                  size="icon"
                  variant="danger"
                  disabled={busy}
                  aria-label={t('ranking.adjust.remove')}
                  onClick={() => void remove(item.id)}
                >
                  <DeleteOutlineOutlinedIcon fontSize="small" aria-hidden="true" />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {canChange && (
        <form onSubmit={(event) => void add(event)} className="flex flex-col gap-2">
          <span className="flex gap-2">
            <label className="flex w-28 shrink-0 flex-col gap-1 font-semibold">
              {t('ranking.adjust.progress')}
              <input
                required
                inputMode="decimal"
                pattern={PROGRESS_PATTERN}
                placeholder="0.3"
                value={progress}
                onChange={(change) => setProgress(change.target.value)}
                className={FIELD_CLASS}
              />
            </label>
            <label className="flex min-w-0 flex-1 flex-col gap-1 font-semibold">
              {t('ranking.adjust.player')}
              <select
                value={playerId}
                onChange={(change) => setPlayerId(change.target.value)}
                className={FIELD_CLASS}
              >
                <option value="">{t('ranking.adjust.nobody')}</option>
                {members.map((member) => (
                  <option key={member.player_id} value={member.player_id}>
                    {member.display_name}
                  </option>
                ))}
              </select>
            </label>
          </span>
          <label className="flex flex-col gap-1 font-semibold">
            {t('ranking.adjust.reason')}
            <input
              required
              maxLength={REASON_MAX_LENGTH}
              value={reason}
              placeholder={t('ranking.adjust.reasonPlaceholder')}
              onChange={(change) => setReason(change.target.value)}
              className={FIELD_CLASS}
            />
          </label>
          <Button type="submit" variant="primary" size="sm" disabled={busy} className="self-start">
            <AddOutlinedIcon fontSize="small" aria-hidden="true" />
            {t('ranking.adjust.add')}
          </Button>
        </form>
      )}
      {error && (
        <p role="alert" className="m-0 rounded-sm border border-rs-danger/60 bg-rs-danger-bg p-2">
          {error}
        </p>
      )}
      {feedback && (
        <p role="status" className="m-0 text-rs-success-text">
          {feedback}
        </p>
      )}
    </section>
  )
}
