import { useEffect, useRef, useState } from 'react'
import ChevronLeftOutlinedIcon from '@mui/icons-material/ChevronLeftOutlined'
import ExpandMoreOutlinedIcon from '@mui/icons-material/ExpandMoreOutlined'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AppShell } from '../../../components/common/AppShell'
import { Button } from '../../../components/ui/Button'
import { SegmentedControl } from '../../../components/ui/SegmentedControl'
import { useDebouncedValue } from '../../../hooks/useDebouncedValue'
import { useIsDesktop } from '../../../hooks/useIsDesktop'
import { useEvents } from '../../events/hooks/useEvents'
import { ReviewDetail } from '../components/ReviewDetail'
import { ReviewList } from '../components/ReviewList'
import { submissionErrorKey } from '../errors'
import { useReviewAccess } from '../hooks/useReviewAccess'
import { REVIEW_PAGE_SIZE, useReviewActions, useReviewQueue } from '../hooks/useSubmissions'
import {
  pickedTile,
  waitsForPreverification,
  type HoldPayload,
  type RejectPayload,
  type ReviewStatus,
  type SubmissionKind,
} from '../types'

type KindFilter = SubmissionKind | 'all'
const TYPING_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT'])
const SEARCH_DELAY_MS = 300

/** Administrator review queue (future-review): every pending submission, oldest first. */
export function ReviewPage() {
  const { t } = useTranslation()
  const isDesktop = useIsDesktop()
  const events = useEvents()
  const access = useReviewAccess()
  // Captains and reviewers only review the active event's other teams (064).
  const reviewable = (events.data ?? []).filter((event) =>
    access.isAdmin ? event.status !== 'draft' : event.id === access.activeEventId,
  )
  const [chosenEventId, setChosenEventId] = useState<string | null>(null)
  const eventId =
    chosenEventId ??
    reviewable.find((event) => event.status === 'active')?.id ??
    reviewable[0]?.id ??
    null
  const [kind, setKind] = useState<KindFilter>('all')
  // Feature 035: accepted submissions are browsed (latest first) to revert mistakes.
  const [status, setStatus] = useState<ReviewStatus>('pending')
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search, SEARCH_DELAY_MS)
  // Feature 095: the queue is browsed one page at a time.
  const [offset, setOffset] = useState(0)
  const queue = useReviewQueue(eventId, kind === 'all' ? null : kind, status, term, offset)
  const pendingCounts = useReviewQueue(eventId, null).data?.counts
  const actions = useReviewActions()
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // Feature 110: the tile picked for a DropTracker drop that fits several, per submission.
  const [tileChoice, setTileChoice] = useState<{ id: string; position: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const reasonRef = useRef<HTMLButtonElement>(null)
  const lastIndex = useRef(0)
  // Position to open once another page arrives (Previous/Next across pages).
  const [pendingIndex, setPendingIndex] = useState<number | null>(null)

  const items = queue.data?.items ?? []
  const total = queue.data?.total ?? 0
  const changingPage = queue.isPlaceholderData
  // The page on screen (the previous one stays visible while another loads).
  const pageStart = queue.data?.offset ?? offset
  const foundIndex = items.findIndex((item) => item.id === selectedId)
  // After a decision the item leaves the queue: keep the same place in the list.
  const index =
    foundIndex >= 0 ? foundIndex : Math.min(lastIndex.current, Math.max(items.length - 1, 0))
  const selected = items[index] ?? null
  const choosingTile = Boolean(selected?.tile_options?.length)
  const tilePosition =
    selected && tileChoice?.id === selected.id ? tileChoice.position : (selected?.position ?? null)
  const tile = selected ? pickedTile(selected, tilePosition) : null
  lastIndex.current = index
  const busy =
    actions.accept.isPending ||
    actions.reject.isPending ||
    actions.revert.isPending ||
    actions.revertRejection.isPending ||
    actions.hold.isPending ||
    actions.release.isPending ||
    actions.revertToHold.isPending
  // Feature 096: decided submissions are browsed (latest first, searchable); held ones are
  // still decided here like pending ones (119).
  const browsing = status === 'accepted' || status === 'rejected'
  const showList = isDesktop || selectedId === null

  useEffect(() => {
    // The page emptied (its last submissions were decided): show the last page with items.
    if (!queue.data || changingPage || offset === 0 || offset < queue.data.total) return
    setOffset(Math.max(0, Math.ceil(queue.data.total / REVIEW_PAGE_SIZE) - 1) * REVIEW_PAGE_SIZE)
  }, [queue.data, changingPage, offset])

  useEffect(() => {
    if (pendingIndex === null || !queue.data || changingPage) return
    const pageItems = queue.data.items
    setSelectedId(pageItems[Math.min(pendingIndex, pageItems.length - 1)]?.id ?? null)
    setPendingIndex(null)
  }, [pendingIndex, queue.data, changingPage])

  const resetPage = () => changePage(0)

  function changePage(next: number) {
    setSelectedId(null)
    setPendingIndex(null)
    lastIndex.current = 0
    setOffset(next)
  }

  /** Opens the submission at a position of the whole queue, loading its page when needed. */
  function select(position: number) {
    if (changingPage || position < 0 || position >= total) return
    setError(null)
    const page = Math.floor(position / REVIEW_PAGE_SIZE) * REVIEW_PAGE_SIZE
    if (page === pageStart) {
      const next = items[position - pageStart]
      if (next) setSelectedId(next.id)
      return
    }
    setOffset(page)
    setPendingIndex(position - page)
  }

  async function decide(run: () => Promise<unknown>, messageKey: string) {
    setError(null)
    setFeedback(null)
    try {
      await run()
      setFeedback(t(messageKey))
      setSelectedId(null)
    } catch (failure) {
      setError(t(submissionErrorKey(failure)))
    }
  }

  const accept = () =>
    selected &&
    void decide(
      () =>
        actions.accept.mutateAsync({
          submissionId: selected.id,
          position: choosingTile ? (tilePosition ?? undefined) : undefined,
        }),
      'review.feedback.accepted',
    )
  const reject = (payload: RejectPayload) =>
    selected &&
    void decide(
      () => actions.reject.mutateAsync({ submissionId: selected.id, payload }),
      'review.feedback.rejected',
    )

  const revert = (payload: RejectPayload) =>
    selected &&
    void decide(
      () => actions.revert.mutateAsync({ submissionId: selected.id, payload }),
      'review.feedback.reverted',
    )

  const revertRejection = () =>
    selected &&
    void decide(
      () => actions.revertRejection.mutateAsync(selected.id),
      'review.feedback.rejectionReverted',
    )

  const hold = (payload: HoldPayload) =>
    selected &&
    void decide(
      () => actions.hold.mutateAsync({ submissionId: selected.id, payload }),
      'review.feedback.held',
    )

  const release = () =>
    selected &&
    void decide(() => actions.release.mutateAsync(selected.id), 'review.feedback.released')

  const revertToHold = (payload: HoldPayload) =>
    selected &&
    void decide(
      () => actions.revertToHold.mutateAsync({ submissionId: selected.id, payload }),
      'review.feedback.revertedToHold',
    )

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (target && (TYPING_TAGS.has(target.tagName) || target.isContentEditable)) return
      // A modal (screenshot viewer, confirmations) owns the keyboard (056).
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return
      // The reason panel (100) owns its keys: 1–5, Enter, Escape.
      if (target?.closest('[data-reason-panel]')) return
      const key = event.key.toLowerCase()
      if (key === 'j') select(pageStart + index + 1)
      else if (key === 'k') select(pageStart + index - 1)
      else if (key === 'a' && selected && tile && !busy && !selected.own_submission && !browsing) {
        const waiting = waitsForPreverification(selected, tile) || Boolean(selected.drop_removed)
        if (!waiting) accept()
      } else if (key === 'r' && status !== 'rejected') {
        event.preventDefault()
        reasonRef.current?.click()
      } else return
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const counts = pendingCounts ?? queue.data?.counts
  return (
    <AppShell desktopPadding="md:px-7 md:pt-[22px]">
      <div className="flex flex-col gap-3 md:gap-3.5">
        {!isDesktop && access.isAdmin && (
          <Link
            to="/admin"
            className="inline-flex min-h-8 items-center gap-0.5 self-start text-[13px] text-rs-gold-bright"
          >
            <ChevronLeftOutlinedIcon sx={{ fontSize: 18 }} aria-hidden="true" />
            {t('admin.title')}
          </Link>
        )}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            {isDesktop && (
              <span className="text-xs font-semibold uppercase tracking-[.18em] text-rs-gold">
                {t('admin.title')}
              </span>
            )}
            <h1 className="m-0 font-display text-[23px] font-bold leading-[1.15] text-rs-gold-bright md:text-[30px]">
              {t('review.title')}
            </h1>
            <span className="text-rs-muted">
              {t(access.isAdmin ? 'review.description' : 'review.teamReviewerDescription')}
            </span>
          </div>
          <div className="flex flex-col items-end gap-2">
            {reviewable.length > 1 && (
              <label className="relative flex w-full items-center md:w-[300px]">
                <span className="sr-only">{t('review.event')}</span>
                <select
                  value={eventId ?? ''}
                  onChange={(change) => {
                    setChosenEventId(change.target.value)
                    resetPage()
                  }}
                  className="min-h-11 w-full appearance-none rounded-[3px] border border-rs-border bg-rs-inset pl-3 pr-9 text-base text-rs-text md:min-h-10 md:text-sm"
                >
                  {reviewable.map((event) => (
                    <option key={event.id} value={event.id}>
                      {event.name} · {t(`events.status.${event.status}`)}
                    </option>
                  ))}
                </select>
                <ExpandMoreOutlinedIcon
                  className="pointer-events-none absolute right-2.5"
                  aria-hidden="true"
                />
              </label>
            )}
            {isDesktop && (
              <span className="flex gap-2.5 text-xs text-rs-muted">{t('review.shortcuts')}</span>
            )}
          </div>
        </div>
        {feedback && (
          <p role="status" className="m-0 text-sm">
            {feedback}
          </p>
        )}
        {events.isLoading || (eventId && queue.isLoading) ? (
          <p role="status" className="text-rs-muted">
            {t('common.loading')}
          </p>
        ) : events.isError || queue.isError ? (
          <p role="alert">{t('common.apiError')}</p>
        ) : !eventId ? (
          <p className="m-0 rounded border border-rs-border bg-rs-surface p-8 text-center text-rs-muted">
            {t('review.noEvent')}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {/* Reverting decided submissions stays admin-only (064, BR-003); every reviewer
                  sees what's on hold (119). */}
              <SegmentedControl<ReviewStatus>
                label={t('review.statusFilter')}
                variant="chip"
                value={status}
                onChange={(value) => {
                  setStatus(value)
                  resetPage()
                  setSearch('')
                }}
                options={[
                  {
                    value: 'pending',
                    label: `${t('review.statuses.pending')} ${counts?.pending ?? 0}`,
                  },
                  {
                    value: 'on_hold',
                    label: `${t('review.statuses.on_hold')} ${counts?.on_hold ?? 0}`,
                  },
                  ...(access.isAdmin
                    ? ([
                        { value: 'accepted', label: t('review.statuses.accepted') },
                        { value: 'rejected', label: t('review.statuses.rejected') },
                      ] as const)
                    : []),
                ]}
              />
              <SegmentedControl<KindFilter>
                label={t('review.filter')}
                variant="chip"
                value={kind}
                onChange={(value) => {
                  setKind(value)
                  resetPage()
                }}
                options={
                  status !== 'pending'
                    ? [
                        { value: 'all', label: t('review.filters.all') },
                        { value: 'preverification', label: t('review.filters.preverification') },
                        { value: 'drop', label: t('review.filters.drop') },
                      ]
                    : [
                        {
                          value: 'all',
                          label: `${t('review.filters.all')} ${counts?.pending ?? 0}`,
                        },
                        {
                          value: 'preverification',
                          label: `${t('review.filters.preverification')} ${counts?.pending_preverification ?? 0}`,
                        },
                        {
                          value: 'drop',
                          label: `${t('review.filters.drop')} ${counts?.pending_drop ?? 0}`,
                        },
                      ]
                }
              />
              {browsing && (
                <input
                  type="search"
                  value={search}
                  onChange={(change) => {
                    setSearch(change.target.value)
                    resetPage()
                  }}
                  aria-label={t('review.search')}
                  placeholder={t('review.search')}
                  className="min-h-10 min-w-0 flex-1 rounded-[3px] border border-rs-border bg-rs-inset px-3 text-sm text-rs-text outline-none placeholder:text-rs-muted focus:border-rs-gold md:max-w-xs"
                />
              )}
              <span className="ml-auto text-[13px] text-rs-muted">
                {t(browsing ? 'review.latestFirst' : 'review.oldestFirst')}
              </span>
            </div>
            {!items.length ? (
              <p className="m-0 rounded border border-rs-border bg-rs-surface p-8 text-center text-rs-muted">
                {t(
                  status === 'accepted'
                    ? 'review.emptyAccepted'
                    : status === 'rejected'
                      ? 'review.emptyRejected'
                      : status === 'on_hold'
                        ? 'review.emptyOnHold'
                        : 'review.empty',
                )}
              </p>
            ) : (
              <div className="flex flex-col items-start gap-4 md:flex-row">
                {showList && (
                  <section className="w-full shrink-0 overflow-hidden rounded border border-rs-border bg-rs-surface md:w-[470px]">
                    <ReviewList
                      items={items}
                      selectedId={isDesktop ? (selected?.id ?? null) : null}
                      onSelect={(item) => {
                        setSelectedId(item.id)
                        setError(null)
                      }}
                    />
                    <div
                      className={`flex items-center justify-between gap-3 border-t border-rs-border p-3 ${isDesktop ? '' : 'flex-col'}`}
                    >
                      <span className="text-[13px] text-rs-muted">
                        {t(isDesktop ? 'review.paginationPage' : 'review.paginationShort', {
                          start: pageStart + 1,
                          end: Math.min(pageStart + items.length, total),
                          total,
                          size: REVIEW_PAGE_SIZE,
                        })}
                      </span>
                      {(isDesktop || total > REVIEW_PAGE_SIZE) && (
                        <span className="flex gap-1.5">
                          <Button
                            size="sm"
                            disabled={pageStart === 0 || changingPage}
                            onClick={() => changePage(Math.max(0, pageStart - REVIEW_PAGE_SIZE))}
                          >
                            {t('review.previousPage')}
                          </Button>
                          <Button
                            size="sm"
                            disabled={pageStart + REVIEW_PAGE_SIZE >= total || changingPage}
                            onClick={() => changePage(pageStart + REVIEW_PAGE_SIZE)}
                          >
                            {t('review.nextPage')}
                          </Button>
                        </span>
                      )}
                    </div>
                  </section>
                )}
                {selected && (isDesktop || selectedId !== null) && (
                  <div className="flex w-full min-w-0 flex-1 flex-col gap-2">
                    {!isDesktop && (
                      <button
                        type="button"
                        onClick={() => setSelectedId(null)}
                        className="inline-flex min-h-11 items-center gap-0.5 self-start text-[13px] text-rs-gold-bright"
                      >
                        <ChevronLeftOutlinedIcon sx={{ fontSize: 18 }} aria-hidden="true" />
                        {t('review.backToQueue')}
                      </button>
                    )}
                    <ReviewDetail
                      key={selected.id}
                      item={selected}
                      index={pageStart + index}
                      total={total}
                      busy={busy}
                      error={error}
                      reasonRef={reasonRef}
                      onPrevious={() => select(pageStart + index - 1)}
                      onNext={() => select(pageStart + index + 1)}
                      onAccept={accept}
                      tilePosition={tilePosition}
                      onPickTile={(position) => setTileChoice({ id: selected.id, position })}
                      onReject={reject}
                      mode={status}
                      onRevert={revert}
                      onRevertRejection={revertRejection}
                      onHold={hold}
                      onRelease={release}
                      onRevertToHold={revertToHold}
                    />
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  )
}
