import type { AcceptedDrop, CardDifficulty, Estimate } from '../cards/types'

export type TileTier = CardDifficulty

/** The viewer's own team progress on a tile (feature 006); weights are progress, not points. */
export interface TileProgress {
  value: number
  requirement: number
  complete: boolean
  points: number
  drops: Array<{ name: string; count: number; progress: number }>
  /** What the team still needs, on average (feature 060). */
  remaining?: Estimate | null
  /** Per-drop bonus card (087): `value` is the points so far, `requirement` the cap. */
  perDrop?: boolean
}

/** A teammate working on a tile (feature 061). */
export interface TileWorker {
  player_id: string
  name: string
  since: string
  expires_at: string
  is_you: boolean
}

export interface TeamActivity {
  tiles: Array<{ position: number; players: TileWorker[] }>
}

export interface WorkedTile {
  position: number
  name: string
  progress: number
  requirement: number
  since: string
}

/** One team member and the tiles they're working on (feature 122). */
export interface MemberActivity {
  player_id: string
  name: string
  /** Their oldest current mark; null when they aren't working on anything. */
  since: string | null
  tiles: WorkedTile[]
}

export interface TeamActivitySummary {
  team_id: string
  team_name: string
  members: MemberActivity[]
}

/** Whose table to read: the captain's own team or, for admins, any team (feature 122). */
export type ActivitySummarySource =
  { kind: 'own'; eventId: string } | { kind: 'admin'; eventId: string; teamId: string }

/** The viewer's own pre-verification on a tile that needs one (feature 062). */
export type PreverificationState = 'needed' | 'pending' | 'accepted'

/** Presentation model of one board tile, mapped from the event board API snapshot. */
export interface Tile {
  id: string
  position: number
  row: number
  col: number
  name: string
  tier: TileTier
  points: number
  requirement: number
  drops: AcceptedDrop[]
  /** The card's description, shown in the tile panel (feature 096). */
  description: string | null
  ruleNote: string | null
  /** The tile's own rules box, only when written (feature 113). */
  rules: string | null
  requiresPreverification: boolean
  /** Only for players who can submit, on tiles that need a pre-verification (062). */
  preverification?: PreverificationState
  /** Bonus-row card (feature 020): shown under the grid, never part of a row or column. */
  bonus: boolean
  /** Per-drop bonus card (087): every drop gives points up to `points` (the board's cap). */
  perDrop?: boolean
  /** Bonus card that also counts drops accepted on other tiles (088). */
  collectsBoardDrops?: boolean
  /** Present only for players on a team in an active or finished event. */
  progress?: TileProgress | null
  imageUrl?: string | null
  imageSourceUrl?: string | null
  imageAttribution?: string | null
  /** Clan artwork credit (feature 041). */
  imageArtist?: string | null
  /** Expected kills and hours for the whole tile (feature 060). */
  estimate?: Estimate | null
  /** Teammates working on it; undefined when the viewer can't see team activity (061). */
  workers?: TileWorker[]
  /** Latest fix of this square during the event (feature 036). */
  lastUpdate?: { reason: string; at: string } | null
}

export type BoardView = 'grid' | 'list'
export type TierFilter = TileTier | 'all'

export interface MatchedDrop {
  name: string
  progressWeight: number
}

/** How a tile relates to the current search and difficulty filter. */
export interface TileMatch {
  /** True when the tile passes both the search and the difficulty filter. */
  matches: boolean
  /** The accepted drop that matched the search, when the tile name itself did not. */
  matchedDrop: MatchedDrop | null
}
