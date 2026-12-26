import { normalizeSearch } from '../../lib/text/search'

/** What the import needs to know of a team. */
export interface NamedTeam {
  id: string
  name: string
}

/** Same rules as the API (feature 126). */
export const INFOGRAPHIC_TYPES = ['image/png', 'image/jpeg', 'image/webp']
const MAX_INFOGRAPHIC_BYTES = 5 * 1024 * 1024
/** `<team>-<tile number>.<extension>`, as in `mack-12.webp`. */
const TILE_FILE_NAME = /^(.+)-(\d+)\.[a-z]+$/i

export type FileProblem = 'type' | 'size' | 'name' | 'tile' | 'team' | 'duplicate'

export interface PlannedFile {
  file: File
  /** The team's short name in the file name; null when the name doesn't fit the pattern. */
  shortName: string | null
  position: number | null
  teamId: string | null
  problem: FileProblem | null
}

/** Problems of the image itself, before looking at its name. */
export function imageProblem(file: File): 'type' | 'size' | null {
  if (!INFOGRAPHIC_TYPES.includes(file.type)) return 'type'
  if (file.size > MAX_INFOGRAPHIC_BYTES) return 'size'
  return null
}

function parseName(name: string): { shortName: string; position: number } | null {
  const match = TILE_FILE_NAME.exec(name)
  return match ? { shortName: match[1].trim().toLowerCase(), position: Number(match[2]) } : null
}

export function shortNames(files: File[]): string[] {
  const names = files.map((file) => parseName(file.name)?.shortName)
  return [...new Set(names.filter((name) => name !== undefined))].sort()
}

/** The only team whose name contains the short name; empty when none or several do. */
export function suggestTeam(shortName: string, teams: NamedTeam[]): string {
  const matches = teams.filter((team) =>
    normalizeSearch(team.name).includes(normalizeSearch(shortName)),
  )
  return matches.length === 1 ? matches[0].id : ''
}

/** Where each file goes, or why it can't be sent. */
export function planFiles(
  files: File[],
  teamOf: Record<string, string>,
  positions: Set<number>,
): PlannedFile[] {
  const planned = files.map((file): PlannedFile => {
    const parsed = parseName(file.name)
    const teamId = (parsed && teamOf[parsed.shortName]) || null
    const problem =
      imageProblem(file) ??
      (!parsed ? 'name' : !positions.has(parsed.position) ? 'tile' : !teamId ? 'team' : null)
    return {
      file,
      shortName: parsed?.shortName ?? null,
      position: parsed?.position ?? null,
      teamId,
      problem,
    }
  })
  const uses = new Map<string, number>()
  const place = (item: PlannedFile) => `${item.teamId}:${item.position}`
  for (const item of planned)
    if (!item.problem) uses.set(place(item), (uses.get(place(item)) ?? 0) + 1)
  return planned.map((item) =>
    !item.problem && uses.get(place(item))! > 1 ? { ...item, problem: 'duplicate' } : item,
  )
}
