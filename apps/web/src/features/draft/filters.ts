import type { Skill } from '../profiles/skills'
import { regionOf, type Region } from '../profiles/timezones'
import type { Activity } from '../profiles/types'
import type { Player } from '../teams/types'

export const SORTS = ['ehb', 'kc', 'name'] as const
export type DraftSort = (typeof SORTS)[number]
export const DEFAULT_MIN_LEVEL = 90
export const DEFAULT_MIN_KC = 1

/** Bosses the boss filter offers (feature 081), with the Wise Old Man entries they add up. */
export const DRAFT_BOSSES = {
  doom_of_mokhaiotl: ['doom_of_mokhaiotl'],
  alchemical_hydra: ['alchemical_hydra'],
  maggot_king: ['maggot_king'],
  theatre_of_blood: ['theatre_of_blood', 'theatre_of_blood_hard_mode'],
  the_fractured_archive: ['the_fractured_archive'],
} as const satisfies Record<string, readonly string[]>
export type DraftBoss = keyof typeof DRAFT_BOSSES
export const DRAFT_BOSS_KEYS = Object.keys(DRAFT_BOSSES) as DraftBoss[]

export interface DraftFilter {
  region: Region | 'all'
  activity: Activity | 'any'
  sort: DraftSort
  /** Feature 032: only players whose bingo account has this skill at `minLevel` or above. */
  skill: Skill | 'any'
  /** null while the field is empty; then any level passes. */
  minLevel: number | null
  /** Feature 081: only players whose bingo account has `minKc` or more at this boss. */
  boss: DraftBoss | 'any'
  /** null while the field is empty; then any KC passes. */
  minKc: number | null
}

export const DEFAULT_FILTER: DraftFilter = {
  region: 'all',
  activity: 'any',
  sort: 'ehb',
  skill: 'any',
  minLevel: DEFAULT_MIN_LEVEL,
  boss: 'any',
  minKc: DEFAULT_MIN_KC,
}

const descending = (a: number | null | undefined, b: number | null | undefined) =>
  (b ?? -1) - (a ?? -1)

/** The bingo account's level, or null when WOM data for it isn't stored yet. */
export function skillLevel(player: Player, skill: Skill): number | null {
  return player.account?.skills?.[skill] ?? null
}

/** The bingo account's KC at one boss, or null when its per-boss KC isn't stored yet. */
export function bossKc(player: Player, boss: DraftBoss): number | null {
  const bosses = player.account?.bosses
  if (!bosses) return null
  return DRAFT_BOSSES[boss].reduce((total, metric) => total + (bosses[metric] ?? 0), 0)
}

const matchesProfile = (player: Player, filter: DraftFilter) =>
  (filter.region === 'all' || regionOf(player.timezone) === filter.region) &&
  (filter.activity === 'any' || player.activity === filter.activity)

/** Players hidden by the skill filter only because their skill data is missing. */
export function withoutSkillData(players: Player[], filter: DraftFilter): number {
  const { skill } = filter
  if (skill === 'any') return 0
  return players.filter(
    (player) => matchesProfile(player, filter) && skillLevel(player, skill) === null,
  ).length
}

/** Players hidden by the boss filter only because their per-boss KC is missing. */
export function withoutBossData(players: Player[], filter: DraftFilter): number {
  const { boss } = filter
  if (boss === 'any') return 0
  return players.filter(
    (player) =>
      matchesProfile(player, filter) && meetsSkill(player, filter) && bossKc(player, boss) === null,
  ).length
}

function meetsBoss(player: Player, filter: DraftFilter): boolean {
  if (filter.boss === 'any') return true
  const kc = bossKc(player, filter.boss)
  return kc !== null && kc >= (filter.minKc ?? 0)
}

function meetsSkill(player: Player, filter: DraftFilter): boolean {
  if (filter.skill === 'any') return true
  const level = skillLevel(player, filter.skill)
  return level !== null && level >= (filter.minLevel ?? 0)
}

/** Filters and orders the loaded players by their bingo account (081); never changes the data. */
export function visiblePlayers(players: Player[], filter: DraftFilter): Player[] {
  const shown = players.filter(
    (player) =>
      matchesProfile(player, filter) && meetsSkill(player, filter) && meetsBoss(player, filter),
  )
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
