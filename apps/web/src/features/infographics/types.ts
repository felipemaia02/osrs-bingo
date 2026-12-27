import type { ProgressionTier } from '../profiles/tier'

/** Images uploaded for the end of bingo page (features 126, 127). `version` changes per upload. */
export interface TileInfographic {
  id: string
  team_id: string
  position: number
  version: string
}

/** The places of the page that take exactly one image (feature 127). */
export type FixedSlot = 'honourable' | 'driest_team' | 'driest_individual'

export interface FixedImage {
  id: string
  slot: FixedSlot
  version: string
}

/** An interesting stat (feature 127). */
export interface TitledImage {
  id: string
  title: string
  /** The infographic that opens on click. */
  version: string
  /** The image of its box; null on the ones sent without it. */
  card_version: string | null
}

/** A team's logo, on its GP card (feature 132). */
export interface TeamLogo {
  id: string
  team_id: string
  version: string
}

/** What a team made in GP, typed by an administrator (feature 127). */
export interface TeamGp {
  team_id: string
  amount: number
}

/** One of a player's drops (feature 131). */
export interface PlayerGpItem {
  name: string
  quantity: number
  amount: number
  /** Null when the item isn't in the site's item list. */
  icon_url: string | null
}

/** What a player of any team made in GP (feature 130). */
export interface PlayerGp {
  name: string
  /** Null for a name that wasn't in the event. */
  team_name: string | null
  team_color: string | null
  amount: number
  player_id: string | null
  character_version: string | null
  tier: ProgressionTier | null
  /** Highest value first. */
  items: PlayerGpItem[]
}

export interface EventInfographics {
  tiles: TileInfographic[]
  fixed: FixedImage[]
  images: TitledImage[]
  /** Highest first; only teams with an amount. */
  gp_made: TeamGp[]
  /** Highest first. */
  gp_players: PlayerGp[]
  logos: TeamLogo[]
}
