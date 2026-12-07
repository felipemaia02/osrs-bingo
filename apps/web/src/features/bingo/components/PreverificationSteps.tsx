import CheckOutlinedIcon from '@mui/icons-material/CheckOutlined'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import { useTranslation } from 'react-i18next'
import type { PreverificationState } from '../types'

export type PreverificationStep = PreverificationState | 'rejected'

const STEPS = ['send', 'review', 'drops'] as const
type StepName = (typeof STEPS)[number]
type StepLook = 'done' | 'current' | 'failed' | 'todo'

/** Which step the player is on: send the starting point, wait for an admin, then drops count. */
const CURRENT: Record<PreverificationStep, number> = {
  needed: 0,
  rejected: 0,
  pending: 1,
  accepted: 3,
}

const LOOK: Record<StepLook, string> = {
  done: 'border-rs-success bg-rs-success text-rs-canvas',
  current: 'border-rs-gold-bright bg-rs-gold text-rs-canvas',
  failed: 'border-rs-danger bg-rs-danger text-rs-canvas',
  todo: 'border-rs-border text-rs-muted',
}

function lookOf(state: PreverificationStep, at: number): StepLook {
  const current = CURRENT[state]
  if (at < current) return 'done'
  if (at > current) return 'todo'
  return state === 'rejected' ? 'failed' : 'current'
}

/**
 * Feature 101: the pre-verification as three numbered steps, so players see where they are
 * instead of reading a status word: 1 send your starting point → 2 an admin checks it →
 * 3 your drops count.
 */
export function PreverificationSteps({ state }: { state: PreverificationStep }) {
  const { t } = useTranslation()
  return (
    <ol
      aria-label={t('preverification.steps.label')}
      className="m-0 flex list-none flex-wrap items-center gap-x-1.5 gap-y-1 p-0 text-xs"
    >
      {STEPS.map((step: StepName, at) => {
        const look = lookOf(state, at)
        return (
          <li
            key={step}
            aria-current={look === 'current' || look === 'failed' ? 'step' : undefined}
            className={`flex items-center gap-1.5 ${look === 'todo' ? 'text-rs-muted' : ''}`}
          >
            {at > 0 && (
              <span aria-hidden="true" className="text-rs-muted">
                →
              </span>
            )}
            <span
              aria-hidden="true"
              className={`inline-flex size-5 items-center justify-center rounded-full border text-[11px] font-bold ${LOOK[look]}`}
            >
              {look === 'done' ? (
                <CheckOutlinedIcon sx={{ fontSize: 13 }} />
              ) : look === 'failed' ? (
                <CloseOutlinedIcon sx={{ fontSize: 13 }} />
              ) : (
                at + 1
              )}
            </span>
            <span className={look === 'current' || look === 'failed' ? 'font-semibold' : ''}>
              {t(`preverification.steps.${step}`)}
              <span className="sr-only"> — {t(`preverification.steps.state.${look}`)}</span>
            </span>
          </li>
        )
      })}
    </ol>
  )
}
