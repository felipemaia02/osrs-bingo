import type { ReactNode } from 'react'
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined'
import CheckBoxOutlinedIcon from '@mui/icons-material/CheckBoxOutlined'
import DesktopWindowsOutlinedIcon from '@mui/icons-material/DesktopWindowsOutlined'
import PhoneIphoneOutlinedIcon from '@mui/icons-material/PhoneIphoneOutlined'
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined'
import { Trans, useTranslation } from 'react-i18next'
import {
  DROP_PROOFS,
  bingoProofsFor,
  choosePlatform,
  toggleBingoProof,
  toggleDropProof,
  type ProofAnswers,
  type ProofPlatform,
  type ProofState,
} from '../proofChecklist'

const PLATFORMS: { value: ProofPlatform; Icon: typeof DesktopWindowsOutlinedIcon }[] = [
  { value: 'desktop', Icon: DesktopWindowsOutlinedIcon },
  { value: 'mobile', Icon: PhoneIphoneOutlinedIcon },
]

interface ProofChecklistProps {
  answers: ProofAnswers
  state: ProofState
  onChange: (answers: ProofAnswers) => void
}

/** Feature 120: three quick questions on what the screenshot shows (organizer mockup). */
export function ProofChecklist({ answers, state, onChange }: ProofChecklistProps) {
  const { t } = useTranslation()
  return (
    <section
      aria-labelledby="proof-title"
      className="flex flex-col rounded border border-rs-border bg-rs-surface"
    >
      <div className="flex items-center justify-between gap-2 border-b border-rs-border px-3.5 py-3">
        <h3
          id="proof-title"
          className="m-0 flex items-center gap-2 text-[15px] font-semibold text-rs-text"
        >
          <CheckBoxOutlinedIcon fontSize="small" className="text-rs-gold" aria-hidden="true" />
          {t('submissions.proof.title')}
        </h3>
        <span className="text-xs text-rs-muted">{t('submissions.proof.count')}</span>
      </div>

      <Question
        number={1}
        title={t('submissions.proof.platform.title')}
        status={done(state.platformDone)}
      >
        <div
          role="radiogroup"
          aria-label={t('submissions.proof.platform.title')}
          className="grid grid-cols-2 overflow-hidden rounded-[3px] border border-rs-border"
        >
          {PLATFORMS.map(({ value, Icon }) => {
            const chosen = answers.platform === value
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={chosen}
                onClick={() => onChange(choosePlatform(answers, value))}
                className={`inline-flex min-h-11 items-center justify-center gap-2 text-sm ${
                  chosen
                    ? 'bg-rs-gold font-semibold text-rs-canvas'
                    : 'bg-rs-inset text-rs-muted hover:text-rs-text'
                }`}
              >
                <Icon fontSize="small" aria-hidden="true" />
                {t(`submissions.proof.platform.${value}`)}
              </button>
            )
          })}
        </div>
      </Question>

      <Question
        number={2}
        title={t('submissions.proof.drop.title')}
        status={
          state.withoutDropMessage ? (
            <span className="text-xs text-rs-megarare-text">{t('submissions.proof.check')}</span>
          ) : (
            done(state.dropDone)
          )
        }
      >
        <div className="grid gap-2 sm:grid-cols-2">
          {DROP_PROOFS.map((proof) => (
            <Choice
              key={proof}
              checked={answers.dropProof.includes(proof)}
              label={t(`submissions.proof.drop.${proof}`)}
              hint={t(`submissions.proof.drop.hints.${proof}`, { defaultValue: '' })}
              onToggle={() => onChange(toggleDropProof(answers, proof))}
            />
          ))}
        </div>
        {state.withoutDropMessage && (
          <div
            role="note"
            className="flex gap-2.5 rounded-[3px] border border-rs-megarare bg-rs-megarare-bg px-3 py-2.5 text-[13px]"
          >
            <WarningAmberOutlinedIcon
              fontSize="small"
              className="mt-0.5 shrink-0 text-rs-megarare-text"
              aria-hidden="true"
            />
            <div className="flex flex-col gap-2">
              <strong>{t('submissions.proof.noMessage.title')}</strong>
              {(['filtered', 'noMessage'] as const).map((tip, index) => (
                <p key={tip} className="m-0 flex gap-2">
                  <span
                    aria-hidden="true"
                    className="inline-flex size-5 shrink-0 items-center justify-center rounded-full bg-rs-megarare text-[11px] font-bold text-rs-canvas"
                  >
                    {String.fromCharCode(65 + index)}
                  </span>
                  <span>
                    <Trans
                      i18nKey={`submissions.proof.noMessage.${tip}`}
                      components={{ strong: <strong /> }}
                    />
                  </span>
                </p>
              ))}
              <p className="m-0 border-t border-rs-megarare/40 pt-2 text-rs-muted">
                {t('submissions.proof.noMessage.byHand')}
              </p>
            </div>
          </div>
        )}
      </Question>

      <Question
        number={3}
        title={t('submissions.proof.bingo.title')}
        status={done(state.bingoDone)}
      >
        <div className="grid gap-2 sm:grid-cols-2">
          {bingoProofsFor(answers.platform).map((proof) => (
            <Choice
              key={proof}
              checked={answers.bingoProof.includes(proof)}
              label={t(`submissions.proof.bingo.${proof}`)}
              hint={
                proof === 'xp_tracker'
                  ? t(`submissions.proof.bingo.xpHint.${answers.platform ?? 'desktop'}`)
                  : ''
              }
              onToggle={() => onChange(toggleBingoProof(answers, proof))}
            />
          ))}
        </div>
        {answers.platform === 'mobile' && (
          <p className="m-0 text-xs text-rs-muted">{t('submissions.proof.bingo.womMobile')}</p>
        )}
      </Question>
    </section>
  )

  function done(isDone: boolean): ReactNode {
    if (!isDone) return null
    return (
      <span className="inline-flex items-center gap-1 text-xs text-rs-success-text">
        <CheckCircleOutlineOutlinedIcon sx={{ fontSize: 16 }} aria-hidden="true" />
        {t('submissions.proof.done')}
      </span>
    )
  }
}

function Question({
  number,
  title,
  status,
  children,
}: {
  number: number
  title: string
  status: ReactNode
  children: ReactNode
}) {
  return (
    <fieldset className="m-0 flex min-w-0 flex-col gap-2.5 border-0 border-b border-rs-border/60 px-3.5 py-3 last:border-b-0">
      <legend className="sr-only">{title}</legend>
      <div className="flex items-center justify-between gap-2" aria-hidden="true">
        <span className="flex items-center gap-2 text-[13px] font-semibold">
          <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-full border border-rs-border text-xs text-rs-muted">
            {number}
          </span>
          {title}
        </span>
        {status}
      </div>
      {children}
    </fieldset>
  )
}

function Choice({
  checked,
  label,
  hint,
  onToggle,
}: {
  checked: boolean
  label: string
  hint: string
  onToggle: () => void
}) {
  return (
    <label
      className={`flex cursor-pointer items-start gap-2.5 rounded-[3px] border px-3 py-2.5 text-[13px] ${
        checked
          ? 'border-rs-gold bg-rs-raised'
          : 'border-rs-border bg-rs-inset hover:border-rs-border-strong'
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        className="mt-0.5 size-4 shrink-0 accent-rs-gold"
      />
      <span className="flex flex-col gap-0.5">
        {label}
        {hint && <span className="text-xs text-rs-muted">{hint}</span>}
      </span>
    </label>
  )
}
