import { useDropLabel } from '../../cards/hooks/useDropLabel'
import { cardImageUrl } from '../../cards/artwork'
import { useCallback, useState, type FormEvent } from 'react'
import CheckCircleIcon from '@mui/icons-material/CheckCircle'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined'
import SendOutlinedIcon from '@mui/icons-material/SendOutlined'
import { useTranslation } from 'react-i18next'
import { Badge, type BadgeTone } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { CardImage } from '../../../components/ui/CardImage'
import { FIELD_CLASS } from '../../../components/ui/fieldClass'
import { FormModal } from '../../../components/ui/FormModal'
import { normalizeSearch } from '../../../lib/text/search'
import type { BoardPosition } from '../../boards/types'
import { useOwnTeamScore } from '../../scoring/hooks/useScoring'
import { automaticTwinOf, submissionErrorKey } from '../errors'
import { useAttachScreenshot, useSubmit } from '../hooks/useSubmissions'
import { canSendDrops } from '../preverification'
import type { AutomaticTwin, SubmissionStatus } from '../types'
import { MAX_SCREENSHOTS, screenshotFileError, screenshotsError } from '../screenshotFile'
import { PreverificationSteps } from '../../bingo/components/PreverificationSteps'
import { ManualDropBadge } from '../../cards/components/ManualDropBadge'
import { AutomaticTwinPrompt } from './AutomaticTwinPrompt'
import { ScreenshotsPicker } from './ScreenshotsPicker'
import { ProofChecklist } from './ProofChecklist'
import { NO_ANSWERS, proofState, toProofPayload, type ProofAnswers } from '../proofChecklist'

const NOTE_MAX_LENGTH = 280

const GATE_TONE: Record<SubmissionStatus | 'required', BadgeTone> = {
  required: 'info',
  pending: 'gold',
  accepted: 'success',
  rejected: 'danger',
}

interface SubmitModalProps {
  eventId: string
  positions: BoardPosition[]
  preverification: Map<number, SubmissionStatus>
  /** Card already chosen, e.g. from the pre-verification list. */
  initialPosition?: number
  onSent: (messageKey: string) => void
  onClose: () => void
}

/** One item (or one pre-verification) per submission (feature 008), with one or more
 * screenshots (feature 093). */
export function SubmitModal({
  eventId,
  positions,
  preverification,
  initialPosition,
  onSent,
  onClose,
}: SubmitModalProps) {
  const { t } = useTranslation()
  const dropLabel = useDropLabel()
  const submit = useSubmit()
  const attach = useAttachScreenshot()
  // Feature 099: DropTracker already sent this drop; the player decides what to do.
  const [twin, setTwin] = useState<AutomaticTwin | null>(null)
  const busy = submit.isPending || attach.isPending
  const [query, setQuery] = useState('')
  const [position, setPosition] = useState<number | null>(initialPosition ?? null)
  const [dropKey, setDropKey] = useState<string | null>(null)
  const [files, setFiles] = useState<File[]>([])
  const [note, setNote] = useState('')
  // Feature 120: what the screenshot shows, for drops sent by hand.
  const [answers, setAnswers] = useState<ProofAnswers>(NO_ANSWERS)
  const [errorKey, setErrorKey] = useState<string | null>(null)
  // Feature 109: a card chosen elsewhere (the pre-verification list) is scrolled into view
  // when the list appears, so the player sees which one they picked.
  const scrollToChosen = useCallback((list: HTMLDivElement | null) => {
    const chosen = list?.querySelector<HTMLElement>('[aria-checked="true"]')
    if (!list || !chosen) return
    list.scrollTop = chosen.offsetTop - (list.clientHeight - chosen.offsetHeight) / 2
  }, [])

  // Feature 111: a tile the team already completed takes nothing more.
  const score = useOwnTeamScore(eventId, true)
  const completed = new Set(
    (score.data?.tiles ?? []).filter((tile) => tile.complete).map((tile) => tile.position),
  )
  const slot = positions.find((item) => item.position === position) ?? null
  const requires = Boolean(slot?.card.requires_preverification)
  const gate = slot ? preverification.get(slot.position) : undefined
  const sendsPreverification = slot !== null && !canSendDrops(requires, gate)
  const chosenDrop = slot?.card.drops.find((drop) => drop.key === dropKey)
  // Only drops marked "Manual submission" (116) ask what the screenshot shows.
  const asksProof = !sendsPreverification && Boolean(chosenDrop?.manual_submission)
  const proof = proofState(answers, note)
  const cards = positions.filter((item) =>
    normalizeSearch(item.card.name).includes(normalizeSearch(query)),
  )

  function choose(next: number) {
    setPosition(next)
    setDropKey(null)
    setErrorKey(null)
    setTwin(null)
  }

  function addFiles(picked: File[]) {
    const problem =
      picked.map(screenshotFileError).find(Boolean) ?? screenshotsError([...files, ...picked])
    setErrorKey(problem)
    setTwin(null)
    if (!problem) setFiles([...files, ...picked])
  }

  function removeFile(index: number) {
    setErrorKey(null)
    setTwin(null)
    setFiles(files.filter((_, current) => current !== index))
  }

  async function send(event: FormEvent | null, newDropConfirmed = false) {
    event?.preventDefault()
    setErrorKey(null)
    setTwin(null)
    if (!slot) return setErrorKey('submissions.errors.cardRequired')
    if (!sendsPreverification && !dropKey) return setErrorKey('submissions.errors.dropRequired')
    if (!files.length) return setErrorKey('submissions.errors.screenshotRequired')
    if (asksProof && proof.missingKey) return setErrorKey(proof.missingKey)
    try {
      await submit.mutateAsync({
        eventId,
        payload: {
          kind: sendsPreverification ? 'preverification' : 'drop',
          position: slot.position,
          dropKey: sendsPreverification ? null : dropKey,
          note,
          screenshots: files,
          ...(newDropConfirmed && { newDropConfirmed }),
          proof: asksProof ? toProofPayload(answers) : null,
        },
      })
      onSent(
        sendsPreverification
          ? 'submissions.feedback.preverificationSent'
          : 'submissions.feedback.sent',
      )
    } catch (error) {
      const automatic = automaticTwinOf(error)
      if (automatic) setTwin(automatic)
      else setErrorKey(submissionErrorKey(error))
    }
  }

  async function attachToTwin() {
    if (!twin || !files.length) return
    try {
      // The DropTracker drop takes one image: the first one picked.
      await attach.mutateAsync({ submissionId: twin.id, screenshot: files[0] })
      onSent('submissions.feedback.screenshotSent')
    } catch (error) {
      setTwin(null)
      setErrorKey(submissionErrorKey(error))
    }
  }

  const gateLabel = (item: BoardPosition) => {
    if (!item.card.requires_preverification) return null
    const state = preverification.get(item.position) ?? 'required'
    return <Badge tone={GATE_TONE[state]}>{t(`submissions.gate.${state}`)}</Badge>
  }

  return (
    <FormModal title={t('submissions.submitTitle')} busy={busy} onClose={onClose}>
      <form onSubmit={(event) => void send(event)} className="flex flex-col gap-4">
        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-2 text-[13px] font-semibold">{t('submissions.form.card')}</legend>
          <label className="relative flex items-center">
            <SearchOutlinedIcon
              fontSize="small"
              className="pointer-events-none absolute left-2.5 text-rs-muted"
              aria-hidden="true"
            />
            <span className="sr-only">{t('submissions.form.searchCard')}</span>
            <input
              type="search"
              value={query}
              onChange={(change) => setQuery(change.target.value)}
              placeholder={t('submissions.form.searchCard')}
              className={`${FIELD_CLASS} pl-[38px]`}
            />
          </label>
          <div
            ref={scrollToChosen}
            role="radiogroup"
            aria-label={t('submissions.form.card')}
            className="relative flex max-h-60 flex-col overflow-y-auto rounded-[3px] border border-rs-border"
          >
            {cards.map((item) => {
              const selected = item.position === position
              const done = completed.has(item.position)
              return (
                <button
                  key={item.position}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={done}
                  onClick={() => choose(item.position)}
                  className={`flex min-h-12 items-center gap-3 border-b border-rs-border/45 px-3 py-1.5 text-left last:border-b-0 disabled:cursor-not-allowed disabled:opacity-60 ${
                    selected
                      ? 'bg-rs-raised shadow-[inset_4px_0_0_theme(colors.rs.gold-bright),inset_0_0_0_1px_theme(colors.rs.gold)]'
                      : 'bg-rs-inset'
                  }`}
                >
                  <CardImage
                    name={item.card.name}
                    imageUrl={cardImageUrl(item.card)}
                    className="h-9 w-10 shrink-0"
                  />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span
                      className={`truncate font-semibold ${selected ? 'text-rs-gold-bright' : ''}`}
                    >
                      {item.card.name}
                    </span>
                    <span className="text-xs text-rs-muted">
                      {item.bonus
                        ? `★ ${t('board.bonus.card')}`
                        : t('submissions.form.positionLabel', {
                            row: item.row,
                            column: item.column,
                          })}
                    </span>
                  </span>
                  {done ? (
                    <Badge tone="success">{t('submissions.form.tileComplete')}</Badge>
                  ) : (
                    gateLabel(item)
                  )}
                  {selected && (
                    <CheckCircleIcon
                      fontSize="small"
                      className="shrink-0 text-rs-gold-bright"
                      aria-hidden="true"
                    />
                  )}
                </button>
              )
            })}
            {!cards.length && (
              <p className="m-0 p-4 text-center text-sm text-rs-muted">
                {t('submissions.form.noCards')}
              </p>
            )}
          </div>
        </fieldset>

        {slot && sendsPreverification && (
          <p className="m-0 flex gap-2.5 rounded border border-rs-info bg-rs-info-bg px-3.5 py-2.5 text-[13px] text-rs-info-banner-text">
            <InfoOutlinedIcon fontSize="small" aria-hidden="true" />
            <span className="flex flex-col gap-1">
              <strong>
                {t(
                  gate === 'rejected'
                    ? 'submissions.form.preverificationRejected'
                    : 'submissions.form.preverificationNeeded',
                  { card: slot.card.name },
                )}
              </strong>
              <span>{t('submissions.form.preverificationFirst')}</span>
              {/* The card's own instructions say what the screenshot must show. */}
              {slot.card.rule_note && (
                <span className="whitespace-pre-line">
                  <strong>{t('preverification.whatToShow')}</strong> {slot.card.rule_note}
                </span>
              )}
              <PreverificationSteps state={gate === 'rejected' ? 'rejected' : 'needed'} />
            </span>
          </p>
        )}
        {slot && !sendsPreverification && (
          <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
            <legend className="mb-2 text-[13px] font-semibold">
              {t('submissions.form.item', { card: slot.card.name })}
            </legend>
            {requires && gate === 'pending' && (
              <div className="mb-1 flex flex-col gap-1.5 rounded-[3px] border border-rs-info bg-rs-info-bg px-3 py-2 text-xs text-rs-info-banner-text">
                <PreverificationSteps state="pending" />
                <span>{t('submissions.form.gatePending')}</span>
              </div>
            )}
            {slot.card.drops.map((drop) => (
              <label
                key={drop.key}
                className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[3px] border px-3 ${
                  dropKey === drop.key
                    ? 'border-rs-gold-bright bg-rs-raised'
                    : 'border-rs-border bg-rs-inset'
                }`}
              >
                <input
                  type="radio"
                  name="drop"
                  value={drop.key}
                  checked={dropKey === drop.key}
                  onChange={() => {
                    setDropKey(drop.key)
                    setTwin(null)
                  }}
                  className="accent-rs-gold"
                />
                <span className="flex flex-1 flex-wrap items-center gap-1.5">
                  {dropLabel(drop)}
                  {drop.manual_submission && <ManualDropBadge />}
                </span>
                <span className="text-[13px] font-semibold text-rs-gold-bright">
                  {t('cards.rules.progress', { count: drop.progress_weight })}
                </span>
              </label>
            ))}
          </fieldset>
        )}

        {asksProof && <ProofChecklist answers={answers} state={proof} onChange={setAnswers} />}

        <ScreenshotsPicker files={files} onAdd={addFiles} onRemove={removeFile} />

        <label className="flex flex-col gap-1 text-[13px] font-semibold">
          {t(
            asksProof && proof.needsNote
              ? 'submissions.proof.noteRequired'
              : 'submissions.form.note',
          )}
          <textarea
            rows={2}
            maxLength={NOTE_MAX_LENGTH}
            value={note}
            required={asksProof && proof.needsNote}
            placeholder={
              asksProof && proof.needsNote ? t('submissions.proof.notePlaceholder') : undefined
            }
            onChange={(change) => setNote(change.target.value)}
            className={`${FIELD_CLASS} resize-y py-2 font-normal ${
              asksProof && proof.needsNote && !note.trim() ? 'border-rs-megarare' : ''
            }`}
          />
        </label>

        {twin && slot && (
          <AutomaticTwinPrompt
            twin={twin}
            itemName={dropLabel(
              slot.card.drops.find((drop) => drop.key === dropKey) ?? slot.card.drops[0],
            )}
            busy={busy}
            onAttach={
              twin.status === 'pending' && twin.screenshot_count === 0 ? attachToTwin : undefined
            }
            onSame={onClose}
            onAnother={() => void send(null, true)}
          />
        )}
        {errorKey && (
          <p
            role="alert"
            className="m-0 rounded-sm border border-rs-danger/60 bg-rs-danger-bg p-3 text-sm"
          >
            {t(errorKey, { max: MAX_SCREENSHOTS })}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {asksProof && proof.missingKey && (
            <span className="mr-auto text-[13px] text-rs-megarare-text">{t(proof.missingKey)}</span>
          )}
          <Button onClick={onClose} disabled={busy}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={busy || twin !== null || (asksProof && !proof.ready)}
          >
            <SendOutlinedIcon fontSize="small" aria-hidden="true" />
            {t(
              submit.isPending
                ? 'common.saving'
                : sendsPreverification
                  ? 'submissions.form.sendPreverification'
                  : 'submissions.form.send',
            )}
          </Button>
        </div>
      </form>
    </FormModal>
  )
}
