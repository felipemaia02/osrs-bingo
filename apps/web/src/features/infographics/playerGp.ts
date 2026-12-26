import type { PlayerContribution } from '../scoring/types'
import { parseGp } from './gp'

/** Same limits as the API. */
export const MAX_GP_PLAYERS = 500
const NAME_MAX_LENGTH = 30

/** A name, then an amount: "Flock Cam 26 1.2B". Pasted cells come with a tab between them. */
const LINE = /^(.+?)[\s,;:]+([\d.,]+\s*[kmb]?)(?:\s*gp)?$/i
const CELLS = /^([^\t]+?)\s*\t+\s*([^\t]+?)(?:\s*gp)?$/i

export interface PlayerGpLine {
  name: string
  amount: number
  /** Null when no player of the event has this name. */
  player: PlayerContribution | null
}

export interface PlayerGpProblem {
  line: number
  text: string
  kind: 'unreadable' | 'repeated'
}

export interface PlayerGpText {
  rows: PlayerGpLine[]
  problems: PlayerGpProblem[]
  /** A first line of titles, such as "RSN GP". */
  header: string | null
}

/** The game treats spaces, "-" and "_" in names as the same, and ignores capitals. */
const nameKey = (name: string) =>
  name
    .trim()
    .replace(/[\s_-]+/g, ' ')
    .toLowerCase()

/** Reads one player per line and finds each of them in the event (feature 130). */
export function readPlayerGp(text: string, players: PlayerContribution[]): PlayerGpText {
  const known = new Map(players.map((player) => [nameKey(player.display_name), player]))
  const seen = new Set<string>()
  const result: PlayerGpText = { rows: [], problems: [], header: null }
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim()
    if (!line) return
    const [, name = '', value = ''] = CELLS.exec(line) ?? LINE.exec(line) ?? []
    const amount = parseGp(value)
    const isFirst = !result.header && !result.rows.length && !result.problems.length
    if (amount === null || name.length > NAME_MAX_LENGTH) {
      if (isFirst && !/\d/.test(line)) result.header = line
      else result.problems.push({ line: index + 1, text: line, kind: 'unreadable' })
      return
    }
    const key = nameKey(name)
    if (seen.has(key)) {
      result.problems.push({ line: index + 1, text: line, kind: 'repeated' })
      return
    }
    seen.add(key)
    result.rows.push({ name, amount, player: known.get(key) ?? null })
  })
  return result
}
