import type { ProofChecklistPayload } from './proofChecklist'
export type SubmissionKind = 'drop' | 'preverification'
export type SubmissionStatus = 'pending' | 'accepted' | 'rejected'
export type RejectionReason =
  'unreadable_screenshot' | 'item_mismatch' | 'outside_event_period' | 'duplicate' | 'other'

export const REJECTION_REASONS: RejectionReason[] = [
  'unreadable_screenshot',
  'item_mismatch',
  'outside_event_period',
  'duplicate',
  'other',
]

export interface Submission {
  id: string
  event_id: string
  kind: SubmissionKind
  status: SubmissionStatus
  position: number
  row: number
  column: number
  card_id: string
  card_revision: number
  card_name: string
  drop_key: string | null
  drop_name: string | null
  progress_weight: number | null
  quantity: number
  note: string | null
  /** The card's pre-verification instructions (pre-verification submissions). */
  preverification_note?: string | null
  submitted_at: string
  reviewed_at: string | null
  reviewer_name: string | null
  rejection_reason: RejectionReason | null
  rejection_note: string | null
  /** "droptracker" for drops pulled automatically from DropTracker (feature 030). */
  source?: 'manual' | 'droptracker' | 'bot'
  /** DropTracker drops can arrive without an image. */
  has_screenshot?: boolean
  /** How many images were sent with it (feature 093). */
  screenshot_count?: number
  /** A DropTracker drop whose screenshot the player sent afterwards (feature 057). */
  screenshot_from_player?: boolean
  /** Set when an admin reverted this accepted submission (feature 035). */
  reverted_at?: string | null
  /** Sent by hand (or bot) and also by DropTracker: when DropTracker saw the drop (102). */
  droptracker_confirmed_at?: string | null
  droptracker_image_url?: string | null
  /** The player's "Check your screenshot" answers (feature 120). */
  proof_checklist?: ProofChecklistPayload | null
  /** A pending submission a reviewer put on hold (feature 119): when, who and why. */
  held_at?: string | null
  held_by_name?: string | null
  hold_note?: string | null
}

export interface SubmissionCounts {
  all: number
  pending: number
  accepted: number
  rejected: number
}

export interface OwnSubmissions {
  items: Submission[]
  counts: SubmissionCounts
}

export interface ReviewItem extends Submission {
  player_id: string
  player_name: string
  team_id: string
  team_name: string | null
  team_color: string | null
  requires_preverification: boolean
  preverification_status: SubmissionStatus | null
  within_event: boolean
  /** The reviewing admin sent this submission: another admin reviews it (feature 054). */
  own_submission?: boolean
  /** The card was fixed during the event and no longer has this item (feature 036). */
  drop_removed?: boolean
  /** Pending/accepted submissions that look like the same drop, with why (035, 099). */
  duplicates?: DuplicateRef[]
  /** The same DropTracker drop on other tiles: each tile counts it, not a duplicate (104). */
  also_on?: OtherTileRef[]
  /** A DropTracker drop that fits several main-board tiles: the reviewer picks one (110). */
  tile_options?: TileOption[]
}

/** A main-board tile a DropTracker drop fits (feature 110). */
export interface TileOption {
  position: number
  row: number
  column: number
  card_name: string
  drop_name: string
  progress_weight: number
  requires_preverification: boolean
  preverification_status: SubmissionStatus | null
}

/** The tile the drop counts on: the one the reviewer picked, or where it was queued (110). */
export function pickedTile(item: ReviewItem, position: number | null): TileOption {
  const options = item.tile_options ?? []
  return (
    options.find((option) => option.position === position) ?? {
      position: item.position,
      row: item.row,
      column: item.column,
      card_name: item.card_name,
      drop_name: item.drop_name ?? '',
      progress_weight: item.progress_weight ?? 0,
      requires_preverification: item.requires_preverification,
      preverification_status: item.preverification_status,
    }
  )
}

/** A drop waits for the player's pre-verification on the tile it counts on (008, 110). */
export function waitsForPreverification(item: ReviewItem, tile: TileOption): boolean {
  return (
    item.kind === 'drop' &&
    tile.requires_preverification &&
    tile.preverification_status !== 'accepted'
  )
}

export interface OtherTileRef {
  id: string
  position: number
  card_name: string
  status: SubmissionStatus
}

/** Why two drop submissions look like the same drop (feature 099). */
export type DuplicateReason = 'same_screenshot' | 'same_item' | 'screenshot_sent_before'

/** The other submission of a likely duplicate pair (feature 099). */
export interface DuplicateRef {
  id: string
  reason: DuplicateReason
  player_name: string
  drop_name: string | null
  status: SubmissionStatus
  source: 'manual' | 'droptracker' | 'bot'
  submitted_at: string
  screenshot_count: number
}

/** The strongest reason among a submission's duplicates: an identical screenshot wins. */
const DUPLICATE_STRENGTH: DuplicateReason[] = [
  'same_screenshot',
  'same_item',
  'screenshot_sent_before',
]

export function strongestDuplicate(duplicates: DuplicateRef[] = []): DuplicateReason | null {
  return (
    DUPLICATE_STRENGTH.find((reason) => duplicates.some((ref) => ref.reason === reason)) ?? null
  )
}

/** What the submission's team already has on that tile (feature 035). */
export interface TileHistoryItem {
  id: string
  player_name: string
  drop_name: string | null
  progress_weight: number | null
  status: SubmissionStatus
  source: 'manual' | 'droptracker' | 'bot'
  submitted_at: string
  has_screenshot: boolean
  same_item: boolean
  /** This entry looks like the same drop as the one under review (035, 099). */
  duplicate_reason?: DuplicateReason | null
  droptracker_confirmed_at?: string | null
}

export interface TileHistory {
  team_id: string
  team_name: string | null
  card_name: string
  progress: number
  requirement: number
  complete: boolean
  items: TileHistoryItem[]
}

/** Queue tabs; "on_hold" is pending submissions put on hold (feature 119). */
export type ReviewStatus = 'pending' | 'on_hold' | 'accepted' | 'rejected'

export interface ReviewQueue {
  items: ReviewItem[]
  total: number
  offset: number
  limit: number
  counts: {
    pending: number
    pending_preverification: number
    pending_drop: number
    /** Held submissions (feature 119); not part of `pending`. */
    on_hold?: number
  }
}

export interface SubmitPayload {
  kind: SubmissionKind
  position: number
  dropKey: string | null
  note: string
  screenshots: File[]
  /** The player says it isn't the drop DropTracker already sent (feature 099). */
  newDropConfirmed?: boolean
  /** "Check your screenshot" answers, for drops (feature 120). */
  proof?: ProofChecklistPayload | null
}

/** The DropTracker submission a manual drop would repeat (feature 099). */
export interface AutomaticTwin {
  id: string
  submitted_at: string
  status: SubmissionStatus
  screenshot_count: number
}

export interface HoldPayload {
  note: string | null
}

export interface RejectPayload {
  reason: RejectionReason
  note: string | null
}

type Source = 'manual' | 'droptracker' | 'bot' | undefined

/** One sent by DropTracker, the other by hand: most likely the same item sent twice (107). */
export function fromBothSources(one: Source, other: Source): boolean {
  return (one === 'droptracker') !== (other === 'droptracker')
}

export function sentByBothSources(item: Pick<ReviewItem, 'source' | 'duplicates'>): boolean {
  return (item.duplicates ?? []).some(
    (ref) => ref.reason === 'same_item' && fromBothSources(item.source, ref.source),
  )
}
