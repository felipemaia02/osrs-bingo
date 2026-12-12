import { AxiosError } from 'axios'
import type {
  AcceptedDrop,
  CardArtwork,
  CardCategory,
  CardDifficulty,
  CardRevisionPayload,
  CardSummary,
  WikiImage,
} from './types'

/** One accepted drop while the card is being edited (feature 033: rows instead of text). */
export interface DropRow {
  uid: string
  /** Stable key of a drop that already exists in the revision; null for new drops. */
  key: string | null
  name: string
  itemIds: number[]
  matchByName: boolean
  iconUrl: string | null
  weight: string
  /** As the wiki writes it ("1/127"); empty when unknown (feature 060). */
  dropRate: string
  /** Whole number ≥ 2 that DropTracker drops must match (feature 090); empty = any amount. */
  exactQuantity: string
  /** Comma-separated monsters/activities DropTracker drops must come from (103); empty = any. */
  onlyFrom: string
  /** Marked "Manual submission" (feature 116). */
  manualSubmission: boolean
  // Kept untouched: the form doesn't edit them, saving must not erase them.
  aliases: string[]
  verificationNote: string | null
  countingRestriction: string | null
}

export interface CardForm {
  name: string
  description: string
  difficulty: CardDifficulty
  tileScore: string
  requirement: string
  drops: DropRow[]
  wikiArticle: string
  wikiImage: WikiImage | null
  /** Clan artwork (feature 041); shown instead of the Wiki image when set. */
  artwork: CardArtwork | null
  ruleNote: string
  rules: string
  requiresPreverification: boolean
  /** Feature 088: in the bonus row, drops accepted on other tiles also count here. */
  collectsBoardDrops: boolean
  categories: CardCategory[]
  /** WOM boss metric whose EHB rate filled kills per hour (feature 060). */
  ehbBoss: string
  killsPerHour: string
  /** Feature 075: unchecked hides the fields and saves them empty. */
  hasDropRates: boolean
  hasTimeEstimate: boolean
  changeReason: string
}

export const CARD_DIFFICULTIES: CardDifficulty[] = ['Low', 'Mid', 'High', 'Raid', 'MegaRare']
export const DEFAULT_DROP_WEIGHT = '1'

let rowCounter = 0

export function newDropRow(changes: Partial<DropRow> = {}): DropRow {
  rowCounter += 1
  return {
    uid: `drop-${rowCounter}`,
    key: null,
    name: '',
    itemIds: [],
    matchByName: true,
    iconUrl: null,
    weight: DEFAULT_DROP_WEIGHT,
    dropRate: '',
    exactQuantity: '',
    onlyFrom: '',
    manualSubmission: false,
    aliases: [],
    verificationNote: null,
    countingRestriction: null,
    ...changes,
  }
}

export function emptyForm(): CardForm {
  return {
    name: '',
    description: '',
    difficulty: 'Low',
    tileScore: '5',
    requirement: '1',
    drops: [newDropRow()],
    wikiArticle: '',
    wikiImage: null,
    artwork: null,
    ruleNote: '',
    rules: '',
    requiresPreverification: false,
    collectsBoardDrops: false,
    categories: [],
    ehbBoss: '',
    killsPerHour: '',
    hasDropRates: false,
    hasTimeEstimate: false,
    changeReason: '',
  }
}

/** A positive number from an input, or null when empty or invalid. */
export function positiveOrNull(value: string): number | null {
  const number = Number(value)
  return value.trim() && number > 0 ? number : null
}

/** Case-, accent- and spacing-insensitive, like the API compares item names. */
export function normalizeName(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .join(' ')
}

/** Lowercase, dash-separated key from a name: "Tombs of Amascut" → "tombs-of-amascut". */
function toKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
}

/**
 * The card's permanent key, made from its name so admins never type it. Names without letters
 * or digits get a unique fallback; a name already used by another card is refused by the API.
 */
export function cardSlug(name: string): string {
  return toKey(name) || `card-${Date.now().toString(36)}`
}

export const isLinked = (row: DropRow) => row.itemIds.length > 0

/** "Name | progress" lines of the Paste list option; progress defaults to 1. */
export function parsePastedDrops(text: string): { name: string; weight: string }[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [rawName, rawWeight] = line.split('|').map((part) => part.trim())
      return { name: rawName.split(/\s+/).join(' '), weight: rawWeight || DEFAULT_DROP_WEIGHT }
    })
    .filter((line) => line.name)
}

/** How many of a drop complete the card; null when the numbers aren't valid yet. */
export function dropsNeeded(requirement: string, weight: string): number | null {
  const needed = Number(requirement)
  const each = Number(weight)
  if (!(needed > 0) || !(each > 0)) return null
  return Math.ceil(needed / each)
}

export function cardToForm(card: CardSummary): CardForm {
  const revision = card.revision
  return {
    name: revision.name,
    description: revision.description ?? '',
    difficulty: revision.difficulty,
    tileScore: String(revision.tile_score),
    requirement: String(revision.completion_requirement),
    drops: revision.drops.map((drop) =>
      newDropRow({
        key: drop.key,
        name: drop.name,
        itemIds: drop.item_ids ?? [],
        matchByName: drop.match_by_name ?? true,
        weight: String(drop.progress_weight),
        dropRate: drop.drop_rate ?? '',
        exactQuantity: drop.exact_quantity ? String(drop.exact_quantity) : '',
        onlyFrom: (drop.only_from ?? []).join(', '),
        manualSubmission: drop.manual_submission ?? false,
        aliases: drop.aliases,
        verificationNote: drop.verification_note,
        countingRestriction: drop.counting_restriction,
      }),
    ),
    wikiArticle: revision.wiki_image?.article_title ?? revision.name,
    wikiImage: revision.wiki_image,
    artwork: revision.artwork ?? null,
    ruleNote: revision.rule_note ?? '',
    rules: revision.rules ?? '',
    requiresPreverification: revision.requires_preverification ?? false,
    collectsBoardDrops: revision.collects_board_drops ?? false,
    categories: revision.categories ?? [],
    ehbBoss: revision.ehb_boss ?? '',
    killsPerHour: revision.kills_per_hour ? String(revision.kills_per_hour) : '',
    hasDropRates: revision.drops.some((drop) => Boolean(drop.drop_rate)),
    hasTimeEstimate: Boolean(revision.ehb_boss || revision.kills_per_hour),
    changeReason: '',
  }
}

/**
 * A key for a new drop that no other row uses. A renamed row keeps its stored key, so a new
 * row named like that row's old item would otherwise clash with it ("Tumeken's guardian").
 */
function uniqueKey(name: string, used: Set<string>): string {
  const base = toKey(name)
  let key = base
  for (let suffix = 2; used.has(key); suffix += 1) key = `${base}-${suffix}`
  used.add(key)
  return key
}

/** "Vardorvis, Duke Sucellus" → ["Vardorvis", "Duke Sucellus"] (feature 103). */
function splitSources(text: string): string[] {
  return text
    .split(',')
    .map((source) => source.trim().split(/\s+/).join(' '))
    .filter(Boolean)
}

/** The rows that have a name, as the API stores them. */
export function toAcceptedDrops(rows: DropRow[]): AcceptedDrop[] {
  const named = rows.filter((row) => row.name.trim())
  const used = new Set(named.flatMap((row) => (row.key ? [row.key] : [])))
  return named.map((row) => {
    const name = row.name.trim().split(/\s+/).join(' ')
    return {
      key: row.key ?? uniqueKey(name, used),
      name,
      progress_weight: Number(row.weight),
      aliases: row.aliases,
      verification_note: row.verificationNote,
      counting_restriction: row.countingRestriction,
      item_ids: row.itemIds,
      match_by_name: row.matchByName,
      drop_rate: row.dropRate.trim() || null,
      exact_quantity: row.exactQuantity.trim() ? Number(row.exactQuantity) : null,
      only_from: splitSources(row.onlyFrom),
      manual_submission: row.manualSubmission,
    }
  })
}

/** Revision payload, or null when a drop is invalid (no name, progress ≤ 0 or repeated). */
/** An exact quantity is a whole number from 2 up (feature 090); null means any amount. */
export const MIN_EXACT_QUANTITY = 2

function validExactQuantity(drop: AcceptedDrop): boolean {
  const exact = drop.exact_quantity
  return exact == null || (Number.isInteger(exact) && exact >= MIN_EXACT_QUANTITY)
}

/** Whether unchecking a 075 box would drop values the card has now. */
export function hasRateValues(form: CardForm): boolean {
  return form.drops.some((row) => row.dropRate.trim())
}

export function hasEstimateValues(form: CardForm): boolean {
  return Boolean(form.ehbBoss || form.killsPerHour.trim())
}

export function toRevisionPayload(form: CardForm): CardRevisionPayload | null {
  const drops = toAcceptedDrops(form.drops).map((drop) =>
    form.hasDropRates ? drop : { ...drop, drop_rate: null },
  )
  const names = new Set(drops.map((drop) => normalizeName(drop.name)))
  const keys = new Set(drops.map((drop) => drop.key))
  if (
    !drops.length ||
    names.size !== drops.length ||
    keys.size !== drops.length ||
    drops.some((drop) => !drop.key || !(drop.progress_weight > 0) || !validExactQuantity(drop))
  )
    return null
  return {
    name: form.name,
    description: form.description || null,
    difficulty: form.difficulty,
    tile_score: Number(form.tileScore),
    completion_requirement: Number(form.requirement),
    drops,
    wiki_image: form.wikiImage,
    artwork: form.artwork,
    fallback_image_accepted: !form.wikiImage && !form.artwork,
    rule_note: form.ruleNote || null,
    rules: form.rules.trim() || null,
    requires_preverification: form.requiresPreverification,
    collects_board_drops: form.collectsBoardDrops,
    categories: form.categories,
    ehb_boss: form.hasTimeEstimate ? form.ehbBoss || null : null,
    kills_per_hour: form.hasTimeEstimate ? positiveOrNull(form.killsPerHour) : null,
    change_reason: form.changeReason,
  }
}

const ERROR_TRANSLATION: Record<string, string> = {
  'Card changed while you were editing': 'cards.errors.changed',
  'Card slug already exists': 'cards.errors.slug',
}

export function cardErrorKey(error: unknown): string {
  const detail = error instanceof AxiosError ? error.response?.data?.detail : null
  return (typeof detail === 'string' && ERROR_TRANSLATION[detail]) || 'common.apiError'
}
