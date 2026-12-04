import type { Player } from '../teams/types'
import type { BingoEvent, RulesAddendum } from './types'

/** Whether an event has anything to show: written rules or clarifications (feature 036). */
export function hasRules(event: { rules_text?: string | null; rules_addenda?: RulesAddendum[] }) {
  return Boolean(event.rules_text) || Boolean(event.rules_addenda?.length)
}

/** Whether players can request to join: the admin keeps registrations open (085). */
export function canJoin(event: Pick<BingoEvent, 'status' | 'registration_open'>) {
  return event.status !== 'finished' && Boolean(event.registration_open)
}

/** Whether the player's registration keeps them from joining again: removed ones don't (047). */
export function blocksJoining(registration: Pick<Player, 'status'> | null | undefined) {
  return Boolean(registration) && registration?.status !== 'removed'
}
