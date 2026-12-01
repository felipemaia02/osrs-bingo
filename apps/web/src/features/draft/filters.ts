import type { Player } from '../teams/types'

export const SORTS = ['ehb', 'kc', 'name'] as const
export type DraftSort = (typeof SORTS)[number]

/** Bosses an admin can mark a player as doing (feature 084). */
export const DRAFT_BOSSES = [
  'doom_of_mokhaiotl',
  'alchemical_hydra',
  'maggot_king',
  'theatre_of_blood',
  'the_fractured_archive',
] as const
export type DraftBoss = (typeof DRAFT_BOSSES)[number]

export interface DraftFilter {
  sort: DraftSort
  /** Feature 084: only players an admin marked as doing this boss. */
  boss: DraftBoss | 'any'
}

export const DEFAULT_FILTER: DraftFilter = { sort: 'ehb', boss: 'any' }

const descending = (a: number | null | undefined, b: number | null | undefined) =>
  (b ?? -1) - (a ?? -1)

const doesBoss = (player: Player, filter: DraftFilter) =>
  filter.boss === 'any' || (player.bosses ?? []).includes(filter.boss)

/** Filters and orders the loaded players by their bingo account (081); never changes the data. */
export function visiblePlayers(players: Player[], filter: DraftFilter): Player[] {
  const shown = players.filter((player) => doesBoss(player, filter))
  const byName = (a: Player, b: Player) => a.display_name.localeCompare(b.display_name)
  return [...shown].sort((a, b) =>
    filter.sort === 'name'
      ? byName(a, b)
      : descending(
          filter.sort === 'ehb' ? a.account_ehb : a.account_boss_kc,
          filter.sort === 'ehb' ? b.account_ehb : b.account_boss_kc,
        ) || byName(a, b),
  )
}
