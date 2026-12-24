import type { PodiumTeam, PodiumTile } from '../../../scoring/types'

export function tileResult(team: PodiumTeam, position: number): PodiumTile | undefined {
  return team.tiles.find((tile) => tile.position === position)
}

/** The podium teams that completed a tile, in podium order. */
export function completedBy(teams: PodiumTeam[], position: number): PodiumTeam[] {
  return teams.filter((team) => tileResult(team, position)?.complete)
}
