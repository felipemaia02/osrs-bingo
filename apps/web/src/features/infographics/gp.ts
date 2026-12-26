/** Same limit as the API. */
const MAX_GP = 1e15
const UNITS = { K: 1e3, M: 1e6, B: 1e9 } as const
type Unit = keyof typeof UNITS
const LARGEST_FIRST: Unit[] = ['B', 'M', 'K']

const SHORT = /^(\d+(?:[.,]\d+)?)\s*([kmb])$/i
/** Whole amounts, plain or in groups of three: a lone "3.48" isn't taken as 348. */
const WHOLE = /^(?:\d+|\d{1,3}(?:[.,\s]\d{3})+)$/

/** GP from what players write: "3.48B", "3480m" or "3,480,000,000"; null when it isn't one. */
export function parseGp(text: string): number | null {
  const value = text.trim()
  const short = SHORT.exec(value)
  const amount = short
    ? Math.round(Number(short[1].replace(',', '.')) * UNITS[short[2].toUpperCase() as Unit])
    : WHOLE.test(value)
      ? Number(value.replace(/\D/g, ''))
      : null
  return amount !== null && amount <= MAX_GP ? amount : null
}

/** "3.48B", as the game shortens it: never rounded up. */
export function formatGp(amount: number, language: string): string {
  const unit = LARGEST_FIRST.find((candidate) => amount >= UNITS[candidate])
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 2 })
  if (!unit) return number.format(amount)
  return `${number.format(Math.floor(amount / (UNITS[unit] / 100)) / 100)}${unit}`
}
