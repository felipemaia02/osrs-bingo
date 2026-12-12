/** "Check your screenshot" answers on a manual drop (feature 120). */
export type ProofPlatform = 'desktop' | 'mobile'
export type DropProof =
  'game_message' | 'clan_broadcast' | 'collection_log' | 'loot_tracker_per_kill' | 'none'
export type BingoProof = 'character_summary' | 'xp_tracker' | 'wom_plugin'

/** As the API stores and returns them. */
export interface ProofChecklistPayload {
  platform: ProofPlatform
  drop_proof: DropProof[]
  bingo_proof: BingoProof[]
}

export interface ProofAnswers {
  platform: ProofPlatform | null
  dropProof: DropProof[]
  bingoProof: BingoProof[]
}

export const NO_ANSWERS: ProofAnswers = { platform: null, dropProof: [], bingoProof: [] }
export const DROP_PROOFS: DropProof[] = [
  'game_message',
  'clan_broadcast',
  'collection_log',
  'loot_tracker_per_kill',
  'none',
]
const COMMON_BINGO_PROOFS: BingoProof[] = ['character_summary', 'xp_tracker']

/** The Wise Old Man plugin is RuneLite only. */
export function bingoProofsFor(platform: ProofPlatform | null): BingoProof[] {
  return platform === 'desktop' ? [...COMMON_BINGO_PROOFS, 'wom_plugin'] : COMMON_BINGO_PROOFS
}

export function choosePlatform(answers: ProofAnswers, platform: ProofPlatform): ProofAnswers {
  const allowed = bingoProofsFor(platform)
  return {
    ...answers,
    platform,
    bingoProof: answers.bingoProof.filter((proof) => allowed.includes(proof)),
  }
}

/** "None of these" stands alone: picking it clears the others, picking another clears it. */
export function toggleDropProof(answers: ProofAnswers, proof: DropProof): ProofAnswers {
  const current = answers.dropProof
  if (current.includes(proof))
    return { ...answers, dropProof: current.filter((item) => item !== proof) }
  return {
    ...answers,
    dropProof: proof === 'none' ? ['none'] : [...current.filter((item) => item !== 'none'), proof],
  }
}

export function toggleBingoProof(answers: ProofAnswers, proof: BingoProof): ProofAnswers {
  const current = answers.bingoProof
  return {
    ...answers,
    bingoProof: current.includes(proof)
      ? current.filter((item) => item !== proof)
      : [...current, proof],
  }
}

export interface ProofState {
  platformDone: boolean
  /** Question 2 answered with a real proof. */
  dropDone: boolean
  /** Question 2 answered "None of these": the note explains why. */
  withoutDropMessage: boolean
  bingoDone: boolean
  needsNote: boolean
  ready: boolean
  /** What still blocks sending, as an i18n key; null when ready. */
  missingKey: string | null
}

export function proofState(answers: ProofAnswers, note: string): ProofState {
  const platformDone = answers.platform !== null
  const withoutDropMessage = answers.dropProof.includes('none')
  const dropDone = answers.dropProof.length > 0 && !withoutDropMessage
  const bingoDone = answers.bingoProof.length > 0
  const noteMissing = withoutDropMessage && !note.trim()
  const missingKey = !platformDone
    ? 'submissions.proof.missing.platform'
    : !answers.dropProof.length
      ? 'submissions.proof.missing.drop'
      : !bingoDone
        ? 'submissions.proof.missing.bingo'
        : noteMissing
          ? 'submissions.proof.missing.note'
          : null
  return {
    platformDone,
    dropDone,
    withoutDropMessage,
    bingoDone,
    needsNote: withoutDropMessage,
    ready: missingKey === null,
    missingKey,
  }
}

export function toProofPayload(answers: ProofAnswers): ProofChecklistPayload | null {
  if (!answers.platform) return null
  return {
    platform: answers.platform,
    drop_proof: answers.dropProof,
    bingo_proof: answers.bingoProof,
  }
}
