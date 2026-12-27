import type {
  FixedImage,
  PlayerGp,
  TeamGp,
  TeamLogo,
  TileInfographic,
  TitledImage,
} from '../infographics/types'
import type { Estimate } from '../cards/types'
import type { EventStatus } from '../events/types'
import type { ProgressionTier } from '../profiles/tier'

export interface DropProgress {
  drop_key: string
  drop_name: string
  count: number
  progress: number
}

export interface TileProgressResponse {
  position: number
  row: number
  column: number
  bonus: boolean
  progress: number
  requirement: number
  complete: boolean
  points: number
  /** Kills and hours the team still needs (feature 060); null once complete. */
  remaining_estimate?: Estimate | null
  drops: DropProgress[]
}

export interface TeamScore {
  event_id: string
  team_id: string
  team_name: string
  team_color: string | null
  total: number
  tile_points: number
  completed_tiles: number
  tile_count: number
  /** Board shape (feature 089): a row has `columns` tiles, a column `rows`. */
  rows: number
  columns: number
  bonus_points: number
  completed_bonus: number
  bonus_count: number
  completed_rows: number[]
  completed_columns: number[]
  row_points: number
  column_points: number
  row_bonus: number | null
  column_bonus: number | null
  tiles: TileProgressResponse[]
  /** Feature 070: the most the board can give and the lines closest to their bonus. */
  max_total?: number
  closest_lines?: LineProgress[]
  calculated_at: string
}

export interface LineProgress {
  axis: 'row' | 'column'
  line: number
  completed: number
  total: number
  bonus: number | null
}

export interface RankingTeam {
  position: number
  tied: boolean
  team_id: string
  team_name: string
  team_color: string | null
  member_count: number
  total: number
  tile_points: number
  completed_tiles: number
  completed_rows: number
  row_points: number
  completed_columns: number
  column_points: number
  bonus_points: number
  completed_bonus: number
  /** Submissions of this team waiting for review (feature 077). */
  pending_submissions?: number
}

export interface PlayerContribution {
  player_id: string
  display_name: string
  team_id: string | null
  contribution: number
}

export interface Ranking {
  event_id: string
  event_name: string
  event_status: EventStatus
  rows: number
  columns: number
  tile_count: number
  bonus_count: number
  row_bonus: number | null
  column_bonus: number | null
  teams: RankingTeam[]
  players: PlayerContribution[]
  calculated_at: string
}

/** One player's accepted drops that counted on a tile (feature 125). */
export interface PodiumDrop {
  /** Null on manual progress (114). */
  name: string | null
  player: string | null
  quantity: number
  progress: number
  manual: boolean
}

export interface PodiumTile {
  position: number
  complete: boolean
  progress: number
  requirement: number
  drops: PodiumDrop[]
}

/** Top 3 of a finished event, public for 7 days after it finishes (feature 071). */
export interface PodiumTeam {
  position: number
  tied: boolean
  team_id: string
  team_name: string
  team_color: string | null
  total: number
  completed_tiles: number
  /** Completed rows plus columns (feature 125). */
  completed_lines: number
  members: string[]
  captain: string | null
  captain_id: string | null
  /** The captain's character image; null without one. */
  character_version: string | null
  tiles: PodiumTile[]
}

/** A podium team's player with their contribution (feature 127). */
export interface PodiumContributor {
  player_id: string
  display_name: string
  team_id: string
  contribution: number
  /** Fraction of the team's contributions, from 0 to 1. */
  team_share: number
  tier: ProgressionTier | null
  character_version: string | null
}

export interface Podium {
  event_id: string
  event_name: string
  start_at: string
  end_at: string
  /** Null only in the preview of an event still running (feature 127). */
  finished_at: string | null
  /** False while submissions still wait for review. */
  final: boolean
  teams: PodiumTeam[]
  /** Best first (feature 127). */
  contributors: PodiumContributor[]
  /** Uploaded images (features 126, 127). */
  infographics: TileInfographic[]
  fixed: FixedImage[]
  images: TitledImage[]
  gp_made: TeamGp[]
  /** Players of every team, highest first (feature 130). */
  gp_players: PlayerGp[]
  /** Of the podium teams (feature 132). */
  logos: TeamLogo[]
}

/** Progress an admin added to a team's tile by hand (feature 114). */
export interface ProgressAdjustment {
  id: string
  team_id: string
  position: number
  card_name: string
  progress: number
  player_id: string | null
  player_name: string | null
  reason: string
  created_by_name: string
  created_at: string
}

export interface ProgressAdjustmentPayload {
  position: number
  progress: number
  player_id: string | null
  reason: string
}
