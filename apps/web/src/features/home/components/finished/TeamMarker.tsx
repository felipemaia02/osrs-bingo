import type { PodiumTeam } from '../../../scoring/types'

/** One podium team on a tile: filled when it completed the tile, outlined when not. Teams keep
 * the legend's order on every tile, and the tile's label names them. */
export function TeamMarker({
  team,
  done,
}: {
  team: Pick<PodiumTeam, 'team_color'>
  done: boolean
}) {
  const color = team.team_color ?? undefined
  return (
    <span
      aria-hidden="true"
      data-done={done}
      className={`size-2 shrink-0 rounded-full border-2 border-rs-border-strong md:size-3 ${
        done && !color ? 'bg-rs-border-strong' : ''
      }`}
      style={{ borderColor: color, backgroundColor: done ? color : undefined }}
    />
  )
}
