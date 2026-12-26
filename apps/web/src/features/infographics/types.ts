/** Images uploaded for the end of bingo page (feature 126). `version` changes per upload. */
export interface TileInfographic {
  id: string
  team_id: string
  position: number
  version: string
}

/** GP, top scorers and similar: not about one tile. */
export interface TitledImage {
  id: string
  title: string
  version: string
}

export interface EventInfographics {
  tiles: TileInfographic[]
  images: TitledImage[]
}
