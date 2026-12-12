import { useState, type RefObject } from 'react'
import CheckCircle from '@mui/icons-material/CheckCircle'
import CheckOutlinedIcon from '@mui/icons-material/CheckOutlined'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import ErrorOutlineOutlinedIcon from '@mui/icons-material/ErrorOutlineOutlined'
import KeyboardArrowDownOutlinedIcon from '@mui/icons-material/KeyboardArrowDownOutlined'
import KeyboardArrowUpOutlinedIcon from '@mui/icons-material/KeyboardArrowUpOutlined'
import PauseCircleOutlineOutlinedIcon from '@mui/icons-material/PauseCircleOutlineOutlined'
import PlayCircleOutlineOutlinedIcon from '@mui/icons-material/PlayCircleOutlineOutlined'
import UndoOutlinedIcon from '@mui/icons-material/UndoOutlined'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { TeamEmblem } from '../../teams/components/TeamEmblem'
import { useSubmissionTime } from '../hooks/useSubmissionTime'
import {
  pickedTile,
  waitsForPreverification,
  type HoldPayload,
  type RejectPayload,
  type ReviewItem,
  type ReviewStatus,
} from '../types'
import { DuplicatePairs } from './DuplicatePairs'
import { HoldPanel } from './HoldPanel'
import { ReasonPanel } from './ReasonPanel'
import { Screenshot, SourceBadge, SubmissionStatusBadge } from './SubmissionParts'
import { TileHistoryPanel } from './TileHistoryPanel'

interface ReviewDetailProps {
  item: ReviewItem
  index: number
  total: number
  busy: boolean
  error: string | null
  /** The Reject (or Revert) button: the R shortcut clicks it to show the reasons (100). */
  reasonRef: RefObject<HTMLButtonElement>
  onPrevious: () => void
  onNext: () => void
  onAccept: () => void
  onReject: (payload: RejectPayload) => void
  /** "accepted": the submission was accepted and can only be reverted (feature 035). */
  mode?: ReviewStatus
  onRevertRejection?: () => void
  onRevert?: (payload: RejectPayload) => void
  /** Feature 110: the tile picked for a DropTracker drop that fits several. */
  tilePosition?: number | null
  onPickTile?: (position: number) => void
  /** Feature 119: wait on a pending one, release a held one, or put a decided one on hold. */
  onHold?: (payload: HoldPayload) => void
  onRelease?: () => void
  onRevertToHold?: (payload: HoldPayload) => void
}

/** The selected submission with its screenshot, rules and decision (future-review detail). */
export function ReviewDetail({
  item,
  index,
  total,
  busy,
  error,
  reasonRef,
  onPrevious,
  onNext,
  onAccept,
  onReject,
  mode = 'pending',
  onRevertRejection,
  onRevert,
  tilePosition = null,
  onPickTile,
  onHold,
  onRelease,
  onRevertToHold,
}: ReviewDetailProps) {
  const { t } = useTranslation()
  const { when } = useSubmissionTime()
  // Feature 100: the reasons show up only after Reject (or Revert) is clicked.
  const [picking, setPicking] = useState(false)
  const [holding, setHolding] = useState(false)
  // Held submissions are still pending: they are accepted or rejected the same way (119).
  const deciding = mode === 'pending' || mode === 'on_hold'
  const preverification = item.kind === 'preverification'
  const tile = pickedTile(item, tilePosition ?? item.position)
  const tileOptions = deciding ? (item.tile_options ?? []) : []
  const waiting = !preverification && waitsForPreverification(item, tile)
  const removed = Boolean(item.drop_removed)
  const reverting = mode === 'accepted'
  // Feature 096: a rejected submission is only shown, never decided again here.
  const rejected = mode === 'rejected'
  const label = 'text-rs-muted'

  return (
    <section
      aria-label={t('review.selected')}
      className="flex min-w-0 flex-1 flex-col rounded border border-rs-border bg-rs-surface"
    >
      <div className="flex items-center justify-between gap-3 border-b border-rs-border px-4 py-3">
        <div className="min-w-0">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-semibold uppercase tracking-[.18em] text-rs-gold">
              {t('review.position', { index: index + 1, total })}
              {preverification ? ` · ${t('submissions.kind.preverification')}` : ''}
            </span>
            <SourceBadge submission={item} />
          </span>
          <h2 className="m-0 mt-0.5 truncate font-display text-[21px] text-rs-gold-bright">
            {preverification ? t('review.initialScreenshot') : item.drop_name} — {item.player_name}
          </h2>
        </div>
        <span className="flex shrink-0 gap-1.5">
          <Button
            size="sm"
            onClick={onPrevious}
            disabled={index === 0}
            aria-label={t('review.previous')}
          >
            <KeyboardArrowUpOutlinedIcon aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            onClick={onNext}
            disabled={index >= total - 1}
            aria-label={t('review.next')}
          >
            <KeyboardArrowDownOutlinedIcon aria-hidden="true" />
          </Button>
        </span>
      </div>
      <div className="flex flex-col gap-4 p-4 lg:flex-row">
        <figure className="m-0 flex w-full shrink-0 flex-col gap-1.5 lg:w-[300px] 2xl:w-[380px]">
          <Screenshot submission={item} className="h-60 w-full" />
          <figcaption className="text-xs text-rs-muted">
            {t(item.screenshot_from_player ? 'review.screenshotFromPlayer' : 'review.openOriginal')}
          </figcaption>
        </figure>
        <div className="flex min-w-0 flex-1 flex-col gap-3.5">
          <dl className="m-0 grid grid-cols-[96px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[13px]">
            <dt className={label}>{t('review.player')}</dt>
            <dd className="m-0 flex flex-wrap items-center gap-1.5">
              <TeamEmblem
                team={{ name: item.team_name ?? '?', color: item.team_color }}
                size="sm"
              />
              {item.player_name}
              {item.team_name && <span className={label}>· {item.team_name}</span>}
            </dd>
            <dt className={label}>{t('review.card')}</dt>
            <dd className="m-0">
              {tile.card_name}{' '}
              <span className={label}>
                · {t('submissions.form.positionLabel', { row: tile.row, column: tile.column })}
              </span>
            </dd>
            {!preverification && (
              <>
                <dt className={label}>{t('review.item')}</dt>
                <dd className="m-0">
                  {tile.drop_name}{' '}
                  <span className="font-semibold text-rs-gold-bright">
                    {t('cards.rules.progress', { count: tile.progress_weight })}
                  </span>
                </dd>
              </>
            )}
            <dt className={label}>{t('review.sent')}</dt>
            <dd className="m-0">{when(item.submitted_at)}</dd>
            <dt className={label}>{t('review.period')}</dt>
            <dd className="m-0 flex items-center gap-1.5">
              {item.within_event ? (
                <CheckCircle
                  sx={{ fontSize: 16 }}
                  className="text-rs-success-text"
                  aria-hidden="true"
                />
              ) : (
                <ErrorOutlineOutlinedIcon
                  sx={{ fontSize: 16 }}
                  className="text-rs-danger-text"
                  aria-hidden="true"
                />
              )}
              {t(item.within_event ? 'review.withinEvent' : 'review.outsideEvent')}
            </dd>
            {tile.requires_preverification && !preverification && (
              <>
                <dt className={label}>{t('review.preverification')}</dt>
                <dd className="m-0 flex items-center gap-1.5">
                  {tile.preverification_status ? (
                    <SubmissionStatusBadge status={tile.preverification_status} />
                  ) : (
                    t('review.preverificationMissing')
                  )}
                </dd>
              </>
            )}
            {preverification && item.preverification_note && (
              <>
                <dt className={label}>{t('review.instructions')}</dt>
                <dd className="m-0 whitespace-pre-line">{item.preverification_note}</dd>
              </>
            )}
            {item.proof_checklist && (
              <>
                <dt className={label}>{t('review.proof.label')}</dt>
                <dd className="m-0 flex flex-col gap-0.5">
                  <span>
                    {t(`submissions.proof.platform.${item.proof_checklist.platform}`)}
                    {' · '}
                    {t('review.proof.drop', {
                      answers: item.proof_checklist.drop_proof
                        .map((proof) => t(`review.proof.short.${proof}`))
                        .join(', '),
                    })}
                    {' · '}
                    {t('review.proof.bingo', {
                      answers: item.proof_checklist.bingo_proof
                        .map((proof) => t(`review.proof.short.${proof}`))
                        .join(', '),
                    })}
                  </span>
                  {item.proof_checklist.drop_proof.includes('none') && (
                    <span className="text-rs-megarare-text">{t('review.proof.noMessage')}</span>
                  )}
                </dd>
              </>
            )}
            {item.note && (
              <>
                <dt className={label}>{t('review.note')}</dt>
                <dd className="m-0">“{item.note}”</dd>
              </>
            )}
          </dl>
          {tileOptions.length > 1 && (
            <div className="m-0 flex flex-col gap-1.5 rounded-[3px] border border-rs-info bg-rs-info-bg px-3 py-2 text-[13px] text-rs-info-banner-text">
              <strong>{t('review.tilePick.title', { count: tileOptions.length })}</strong>
              <span>{t('review.tilePick.hint')}</span>
              <label className="flex flex-wrap items-center gap-2">
                <span className="font-semibold">{t('review.tilePick.label')}</span>
                <span className="relative flex min-w-0 flex-1 items-center">
                  <select
                    value={tile.position}
                    disabled={busy || item.own_submission}
                    onChange={(change) => onPickTile?.(Number(change.target.value))}
                    className="min-h-10 w-full appearance-none rounded-[3px] border border-rs-border bg-rs-inset pl-3 pr-9 text-sm text-rs-text"
                  >
                    {tileOptions.map((option) => (
                      <option key={option.position} value={option.position}>
                        {option.card_name} ·{' '}
                        {t('submissions.form.positionLabel', {
                          row: option.row,
                          column: option.column,
                        })}{' '}
                        · {t('cards.rules.progress', { count: option.progress_weight })}
                      </option>
                    ))}
                  </select>
                  <ExpandMoreOutlinedIcon
                    className="pointer-events-none absolute right-2.5 text-rs-muted"
                    aria-hidden="true"
                  />
                </span>
              </label>
            </div>
          )}
          {deciding && (
            <DuplicatePairs
              item={item}
              busy={busy}
              onRejectAsDuplicate={
                item.own_submission
                  ? undefined
                  : () => onReject({ reason: 'duplicate', note: null })
              }
            />
          )}
          {item.also_on?.length ? (
            <div className="m-0 flex flex-col gap-1 rounded-[3px] border border-rs-info bg-rs-info-bg px-3 py-2 text-[13px] text-rs-info-banner-text">
              <strong>{t('review.alsoOn.title')}</strong>
              <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                {item.also_on.map((other) => (
                  <li key={other.id} className="flex items-center gap-1.5">
                    <span className="font-semibold">{other.card_name}</span>
                    <SubmissionStatusBadge status={other.status} />
                  </li>
                ))}
              </ul>
              <span>{t('review.alsoOn.hint')}</span>
            </div>
          ) : null}
          {item.droptracker_confirmed_at && (
            <p className="m-0 rounded-[3px] border border-rs-success bg-rs-success-bg px-3 py-2 text-[13px]">
              {t('review.droptrackerConfirmed', { when: when(item.droptracker_confirmed_at) })}
              {item.droptracker_image_url && (
                <>
                  {' · '}
                  <a
                    href={item.droptracker_image_url}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-rs-gold-bright underline"
                  >
                    {t('review.droptrackerImage')}
                  </a>
                </>
              )}
            </p>
          )}
          {item.held_at && (
            <p className="m-0 rounded-[3px] border border-rs-info bg-rs-info-bg px-3 py-2 text-[13px] text-rs-info-banner-text">
              {t('review.hold.heldBy', {
                name: item.held_by_name ?? '—',
                when: when(item.held_at),
              })}
              {item.hold_note && <> · {item.hold_note}</>}
            </p>
          )}
          {reverting && (
            <p className="m-0 rounded-[3px] border border-rs-border-strong bg-rs-warning-bg px-3 py-2 text-[13px]">
              {t('review.revert.hint', { name: item.reviewer_name ?? '—' })}
            </p>
          )}
          {removed && (
            <p className="m-0 rounded-[3px] border border-rs-danger/70 bg-rs-danger-bg px-3 py-2 text-[13px]">
              {t('review.dropRemoved')}
            </p>
          )}
          {rejected && (
            <p className="m-0 rounded-[3px] border border-rs-danger/70 bg-rs-danger-bg px-3 py-2 text-[13px]">
              {t('review.rejectedBy', {
                name: item.reviewer_name ?? '—',
                reason: item.rejection_reason
                  ? t(`submissions.reasons.${item.rejection_reason}`)
                  : '—',
              })}
              {item.rejection_note && <> · {item.rejection_note}</>}
              {!item.own_submission && (
                <span className="mt-1 block">{t('review.revertRejection.hint')}</span>
              )}
            </p>
          )}
          {waiting && mode !== 'accepted' && (
            <p className="m-0 rounded-[3px] border border-rs-border-strong bg-rs-warning-bg px-3 py-2 text-[13px]">
              {t('review.waitingPreverification')}
            </p>
          )}
          {item.own_submission && !rejected && (
            <p className="m-0 rounded-[3px] border border-rs-info bg-rs-info-bg px-3 py-2 text-[13px] text-rs-info-banner-text">
              {t('review.ownSubmission')}
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="m-0 rounded-sm border border-rs-danger/60 bg-rs-danger-bg p-3 text-sm"
            >
              {error}
            </p>
          )}
          {holding ? (
            <HoldPanel
              busy={busy}
              confirmLabel={t(deciding ? 'review.hold.action' : 'review.hold.revertAction')}
              onCancel={() => setHolding(false)}
              onConfirm={(payload) => (deciding ? onHold?.(payload) : onRevertToHold?.(payload))}
            />
          ) : picking ? (
            <ReasonPanel
              initial={
                !reverting &&
                (item.duplicates ?? []).some((ref) => ref.reason !== 'screenshot_sent_before')
                  ? 'duplicate'
                  : null
              }
              busy={busy}
              confirmLabel={t(reverting ? 'review.revert.action' : 'review.reasonPanel.confirm')}
              onCancel={() => setPicking(false)}
              onConfirm={(payload) => (reverting ? onRevert?.(payload) : onReject(payload))}
            />
          ) : (
            <div className="mt-1 flex flex-wrap gap-2">
              {!item.own_submission && reverting && (
                <Button
                  ref={reasonRef}
                  variant="danger"
                  disabled={busy}
                  onClick={() => setPicking(true)}
                >
                  <UndoOutlinedIcon fontSize="small" aria-hidden="true" />
                  {t('review.revert.action')}
                </Button>
              )}
              {!item.own_submission && rejected && (
                <Button
                  variant="success"
                  disabled={busy || waiting || removed}
                  onClick={onRevertRejection}
                >
                  <UndoOutlinedIcon fontSize="small" aria-hidden="true" />
                  {t('review.revertRejection.action')}
                </Button>
              )}
              {/* 119: the other branch of both reverts. */}
              {!item.own_submission && (reverting || rejected) && onRevertToHold && (
                <Button disabled={busy} onClick={() => setHolding(true)}>
                  <PauseCircleOutlineOutlinedIcon fontSize="small" aria-hidden="true" />
                  {t('review.hold.revertAction')}
                </Button>
              )}
              {!item.own_submission && deciding && (
                <>
                  <Button
                    variant="success"
                    onClick={onAccept}
                    disabled={busy || waiting || removed}
                  >
                    <CheckOutlinedIcon fontSize="small" aria-hidden="true" />
                    {t('review.accept')}
                    <kbd className="hidden rounded-[3px] border border-rs-canvas px-1.5 text-[11px] md:inline">
                      A
                    </kbd>
                  </Button>
                  <Button
                    ref={reasonRef}
                    variant="danger"
                    disabled={busy}
                    onClick={() => setPicking(true)}
                  >
                    <CloseOutlinedIcon fontSize="small" aria-hidden="true" />
                    {t('review.reject')}
                    <kbd className="hidden rounded-[3px] border border-rs-border px-1.5 text-[11px] md:inline">
                      R
                    </kbd>
                  </Button>
                  {mode === 'pending' && onHold && (
                    <Button disabled={busy} onClick={() => setHolding(true)}>
                      <PauseCircleOutlineOutlinedIcon fontSize="small" aria-hidden="true" />
                      {t('review.hold.action')}
                    </Button>
                  )}
                  {mode === 'on_hold' && onRelease && (
                    <Button disabled={busy} onClick={onRelease}>
                      <PlayCircleOutlineOutlinedIcon fontSize="small" aria-hidden="true" />
                      {t('review.hold.release')}
                    </Button>
                  )}
                </>
              )}
              <Button className="ml-auto" onClick={onNext} disabled={index >= total - 1}>
                {t('review.skip')}
              </Button>
            </div>
          )}
        </div>
      </div>
      <TileHistoryPanel
        item={item}
        position={tile.position !== item.position ? tile.position : undefined}
      />
    </section>
  )
}
