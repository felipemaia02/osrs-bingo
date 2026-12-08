import type {
  AcceptedDrop,
  CardArtwork,
  CardCategory,
  CardDifficulty,
  Estimate,
  CardProvenance,
  WikiImage,
} from '../cards/types'

export interface BoardCardSnapshot {
  card_id: string
  slug: string
  card_revision: number
  name: string
  description: string | null
  difficulty: CardDifficulty
  tile_score: number
  completion_requirement: number
  drops: AcceptedDrop[]
  wiki_image: WikiImage | null
  artwork?: CardArtwork | null
  fallback_image_accepted: boolean
  rule_note: string | null
  /** The tile's own rules, shown apart from the description when written (feature 113). */
  rules?: string | null
  provenance: CardProvenance
  requires_preverification?: boolean
  collects_board_drops?: boolean
  categories?: CardCategory[]
  kills_per_hour?: number | null
  /** Expected kills and hours for the whole tile (feature 060). */
  estimate?: Estimate
}

/** A live fix of a square during the event (feature 036). */
export interface PositionUpdate {
  from_revision: number
  to_revision: number
  reason: string
  updated_by_name: string
  updated_at: string
}

export interface BoardPosition {
  position: number
  row: number
  column: number
  /** Bonus-row card (feature 020). */
  bonus?: boolean
  card: BoardCardSnapshot
  /** Changes made while the event was active, oldest first (feature 036). */
  updates?: PositionUpdate[]
}

export interface EventBoard {
  event_id: string
  status: 'draft' | 'published'
  revision: number
  rows: number
  columns: number
  /** Points per completed row/column (features 006/019); null until set. */
  row_bonus?: number | null
  column_bonus?: number | null
  /** Bonus cards under the grid (feature 020); 0 when there is no bonus row. */
  bonus_slots?: number
  /** Feature 087: how bonus cards score; boards saved earlier use completion and 20. */
  bonus_scoring?: BonusScoringMode
  bonus_cap?: number
  complete: boolean
  positions: BoardPosition[]
  created_at: string
  updated_at: string
  published_at: string | null
}

/** Bonus cards give their points once complete, or every drop's weight up to a cap (087). */
export type BonusScoringMode = 'completion' | 'per_drop'

export interface BonusScoring {
  mode: BonusScoringMode
  cap: number
}

export const DEFAULT_BONUS_CAP = 20

export interface BoardSavePayload {
  expected_revision: number
  rows: number
  columns: number
  row_bonus: number | null
  column_bonus: number | null
  bonus_slots: number
  bonus_scoring: BonusScoringMode
  bonus_cap: number
  positions: Array<{ position: number; card_id: string; card_revision: number }>
}

/** What is being dragged in the builder: a catalog card or a card already on the board. */
export type DragSource =
  { kind: 'catalog'; key: string; name: string } | { kind: 'slot'; position: number; name: string }
