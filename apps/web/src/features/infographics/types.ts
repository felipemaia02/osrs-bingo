/** Images uploaded for the end of bingo page (features 126, 127). `version` changes per upload. */
export interface TileInfographic {
  id: string
  team_id: string
  position: number
  version: string
}

/** The places of the page that take exactly one image (feature 127). */
export type FixedSlot = 'gp' | 'honourable' | 'driest_team' | 'driest_individual'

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

/** What a team made in GP, typed by an administrator (feature 127). */
export interface TeamGp {
  team_id: string
  amount: number
}

export interface EventInfographics {
  tiles: TileInfographic[]
  fixed: FixedImage[]
  images: TitledImage[]
  /** Highest first; only teams with an amount. */
  gp_made: TeamGp[]
}
