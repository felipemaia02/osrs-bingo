import type { PlayerContribution } from '../scoring/types'
import { parseGp } from './gp'

/** Same limits as the API. */
export const MAX_GP_PLAYERS = 500
const NAME_MAX_LENGTH = 30
export const MAX_ITEMS = 50
const ITEM_NAME_MAX_LENGTH = 60
const MAX_QUANTITY = 1e6

/** Pasted cells come with a tab between them; people type "|" or " , ".
 * A comma without a space on both sides can be part of a number. */
const SEPARATOR = /[\t|]|\s,\s/
/** A name, then an amount: "Flock Cam 26 1.2B". */
const LINE = /^(.+?)[\s,;:]+([\d.,]+\s*[kmb]?)(?:\s*gp)?$/i
const GP_SUFFIX = /\s*gp$/i
/** "Seers ring x2" or "2x Seers ring". */
const QUANTITY_AFTER = /^(.+?)\s+x\s?(\d+)$/i
const QUANTITY_BEFORE = /^(\d+)\s?x\s+(.+)$/i

export interface PlayerGpLineItem {
  name: string
  quantity: number
  amount: number
}

export interface PlayerGpLine {
  name: string
  amount: number
  /** Their drops, in the order written (feature 131). */
  items: PlayerGpLineItem[]
  /** Null when no player of the event has this name. */
  player: PlayerContribution | null
}

export interface PlayerGpProblem {
  line: number
  text: string
  kind: 'unreadable' | 'repeated' | 'items'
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

/** The columns of a line, without the empty ones at its end or between the name and the GP. */
function readCells(line: string): string[] {
  if (!SEPARATOR.test(line)) return (LINE.exec(line) ?? []).slice(1)
  const [name, ...values] = line.split(SEPARATOR).map((cell) => cell.trim())
  while (values.length && !values[0]) values.shift()
  while (values.length && !values[values.length - 1]) values.pop()
  return [name, ...values]
}

function readItem(name: string, value: string): PlayerGpLineItem | null {
  const after = QUANTITY_AFTER.exec(name)
  const before = QUANTITY_BEFORE.exec(name)
  const item = after?.[1] ?? before?.[2] ?? name
  const quantity = Number(after?.[2] ?? before?.[1] ?? 1)
  const amount = parseGp(value.replace(GP_SUFFIX, ''))
  const valid =
    item && item.length <= ITEM_NAME_MAX_LENGTH && quantity >= 1 && quantity <= MAX_QUANTITY
  return valid && amount !== null ? { name: item, quantity, amount } : null
}

/** Item and value columns by pairs; null when one is incomplete or there are too many. */
function readItems(cells: string[]): PlayerGpLineItem[] | null {
  const items: PlayerGpLineItem[] = []
  for (let index = 0; index < cells.length; index += 2) {
    const name = cells[index]
    const value = cells[index + 1] ?? ''
    if (!name && !value) continue
    const item = readItem(name, value)
    if (!item || items.length === MAX_ITEMS) return null
    items.push(item)
  }
  return items
}

/** A saved player as a line of the box, ready to be read again. */
export function playerGpLine({ name, amount, items }: Omit<PlayerGpLine, 'player'>): string {
  const gp = (value: number) => value.toLocaleString('en')
  const cells = items.flatMap((item) => [
    item.quantity > 1 ? `${item.name} x${item.quantity}` : item.name,
    gp(item.amount),
  ])
  return [name, gp(amount), ...cells].join('\t')
}

/** Reads one player per line and finds each of them in the event (feature 130). */
export function readPlayerGp(text: string, players: PlayerContribution[]): PlayerGpText {
  const known = new Map(players.map((player) => [nameKey(player.display_name), player]))
  const seen = new Set<string>()
  const result: PlayerGpText = { rows: [], problems: [], header: null }
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim()
    if (!line) return
    const [name = '', value = '', ...itemCells] = readCells(line)
    const amount = parseGp(value.replace(GP_SUFFIX, ''))
    const isFirst = !result.header && !result.rows.length && !result.problems.length
    if (amount === null || !name || name.length > NAME_MAX_LENGTH) {
      // Item titles can have numbers ("Item 1"), so only the first two columns count.
      if (isFirst && !/\d/.test(name ? name + value : line)) result.header = line
      else result.problems.push({ line: index + 1, text: line, kind: 'unreadable' })
      return
    }
    const key = nameKey(name)
    if (seen.has(key)) {
      result.problems.push({ line: index + 1, text: line, kind: 'repeated' })
      return
    }
    seen.add(key)
    const items = readItems(itemCells)
    if (!items) {
      result.problems.push({ line: index + 1, text: line, kind: 'items' })
      return
    }
    result.rows.push({ name, amount, items, player: known.get(key) ?? null })
  })
  return result
}
