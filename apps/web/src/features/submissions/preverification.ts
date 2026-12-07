import type { PreverificationStep } from '../bingo/components/PreverificationSteps'
import type { BoardPosition } from '../boards/types'
import type { Submission, SubmissionStatus } from './types'

const RANK: Record<SubmissionStatus, number> = { rejected: 1, pending: 2, accepted: 3 }

/** Best pre-verification state per board position: accepted > pending > rejected. */
export function preverificationStates(items: Submission[]): Map<number, SubmissionStatus> {
  const states = new Map<number, SubmissionStatus>()
  for (const item of items) {
    if (item.kind !== 'preverification') continue
    const current = states.get(item.position)
    if (!current || RANK[item.status] > RANK[current]) states.set(item.position, item.status)
  }
  return states
}

/** A drop of this card can be sent once its pre-verification is pending or accepted. */
export function canSendDrops(requires: boolean, state: SubmissionStatus | undefined): boolean {
  return !requires || state === 'pending' || state === 'accepted'
}

const STEP_OF: Record<SubmissionStatus, PreverificationStep> = {
  rejected: 'rejected',
  pending: 'pending',
  accepted: 'accepted',
}

export function preverificationStepOf(state: SubmissionStatus | undefined): PreverificationStep {
  return state ? STEP_OF[state] : 'needed'
}

/** Board cards that need a pre-verification (101 follow-up). */
export function gatedPositions(positions: BoardPosition[]): BoardPosition[] {
  return positions.filter((item) => item.card.requires_preverification)
}

/** How many gated cards still wait for the player to send (or resend) the starting point. */
export function preverificationsToSend(
  positions: BoardPosition[],
  gates: Map<number, SubmissionStatus>,
): number {
  return gatedPositions(positions).filter((item) => {
    const step = preverificationStepOf(gates.get(item.position))
    return step === 'needed' || step === 'rejected'
  }).length
}
