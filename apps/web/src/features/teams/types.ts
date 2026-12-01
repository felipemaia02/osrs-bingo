import type { DraftBoss } from '../draft/filters'
import type { TierInfo } from '../profiles/tier'
import type { WikiSync } from '../profiles/types'
import type { Skill } from '../profiles/skills'
import type { CombatSkill } from '../profiles/types'

export interface Team {
  id: string
  event_id: string
  name: string
  color: string | null
  /** Optional emblem image (only when team emblems are enabled). */
  emblem_url?: string | null
  member_count: number
}

export interface Player extends TierInfo {
  id: string
  event_id: string
  team_id: string | null
  /** Feature 037: requested while the event was active; when the player got a team. */
  joined_late?: boolean
  team_assigned_at?: string | null
  display_name: string
  status: 'pending' | 'approved' | 'removed'
  /** Linked Discord username; null for legacy registrations (administrator list only). */
  discord_username?: string | null
  /** When the registration was requested. */
  created_at?: string
  /** Profile account playing the event; null for nickname registrations (before 022). */
  account_id?: string | null
  activity?: 'under_1h' | 'one_to_three_h' | 'over_3h' | null
  buy_in_status?: BuyInStatus | null
  /** The player's team role (023); also on the player's own registration since 064. */
  role?: ParticipantRole | null
  /** Bosses an admin marked the player as doing (feature 084). */
  bosses?: DraftBoss[]
  boss_kc_total?: number | null
  /** Raids KC apart from boss KC (feature 039). */
  raids_kc_total?: number | null
  ehb_total?: number | null
  /** The bingo account alone (feature 081); the totals above add every linked account. */
  account_ehb?: number | null
  account_boss_kc?: number | null
  account_raids_kc?: number | null
  alt_count?: number | null
  timezone?: string | null
  teammates?: string[]
  buy_in_admin_name?: string | null
  /** Draft preview (feature 024): the bingo account and every linked account. */
  account?: AccountSnapshot | null
  accounts?: AccountSnapshot[]
}

export interface AccountSnapshot {
  id: string
  rsn: string
  is_main: boolean
  wom_status: 'found' | 'not_found' | 'unavailable'
  total_level: number | null
  combat_level: number | null
  combat: Partial<Record<CombatSkill, number>> | null
  /** Every skill level from WOM (feature 032); null until the account is read again. */
  skills?: Partial<Record<Skill, number>> | null
  /** Kill count per boss (feature 039); null until the account is read again. */
  bosses?: Record<string, number> | null
  /** Quests and diaries (feature 034); null until the account is read again. */
  wikisync?: WikiSync | null
  ehp: number | null
  ehb: number | null
  boss_kc: number | null
}

export type BuyInStatus = 'pending' | 'paid'
/** Team roles per event; both review the other teams' submissions (064). */
export type ParticipantRole = 'captain' | 'reviewer'
export const BUY_IN_STATUSES: BuyInStatus[] = ['pending', 'paid']
export const PARTICIPANT_ROLES: ParticipantRole[] = ['captain', 'reviewer']
/** Captains lead a team; reviewers can be chosen before the draft (079). */
const ROLES_NEEDING_TEAM: ReadonlySet<ParticipantRole> = new Set(['captain'])

/** The role can't be given yet because the player has no team (079 FR-004). */
export function needsTeam(role: ParticipantRole, player: Pick<Player, 'team_id'>): boolean {
  return ROLES_NEEDING_TEAM.has(role) && !player.team_id
}

export interface ParticipationPayload {
  role: ParticipantRole | null
  buy_in_status: BuyInStatus
  buy_in_admin_id: string | null
  /** Feature 084: bosses the player does; omitted keeps the stored list. */
  bosses?: DraftBoss[]
}

export interface TeamBalance {
  team_id: string
  name: string
  color: string | null
  emblem_url?: string | null
  player_count: number
  boss_kc_total: number
  /** Raids KC apart from boss KC (feature 039). */
  raids_kc_total?: number
  ehb_total: number
  captain: string | null
  /** EHB versus the average per team, in percent. */
  ehb_vs_average: number
  players_short: number
  balanced: boolean
}

export interface TeamBalanceResponse {
  average_ehb: number
  teams: TeamBalance[]
}

export interface TeamPayload {
  name: string
  color: string | null
  /** Kept as is when renaming (the API replaces every team field). */
  emblem_url?: string | null
}

/** Join request (feature 022); the three agreements must be true. */
export interface JoinPayload {
  account_id: string
  activity: 'under_1h' | 'one_to_three_h' | 'over_3h' | null
  teammate_ids: string[]
  accept_rules: true
  accept_drop_account: true
  accept_team: true
}

export type RosterGroup = 'pending' | 'unassigned' | 'assigned'
export interface PlayerFilters {
  group: RosterGroup
  search: string
  team_id?: string
  offset: number
  limit: number
}
export interface PlayerPage {
  items: Player[]
  total: number
  offset: number
  limit: number
  counts: Record<RosterGroup, number>
}

/** Result of an approve/remove action on selected registrations. */
export interface SelectionResult {
  changed: number
  skipped: number
}

/** Draft preview (feature 024): captains per team and players still without a team. */
export interface DraftCaptain {
  team_id: string
  team_name: string
  color: string | null
  emblem_url?: string | null
  captain: string | null
  captain_ehb: number | null
}

export interface DraftPreview {
  captains: DraftCaptain[]
  players: Player[]
  /** Approved players already on a team, for the pinned rosters (feature 049). */
  members: Player[]
}

/** Result of saving the draft board (feature 076). */
export interface DraftSaveResult {
  changed: number
  skipped: string[]
}
