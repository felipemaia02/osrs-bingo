const DROPTRACKER_URL = 'https://www.droptracker.io'

/** The player's DropTracker page ("Iron Maia" → /players/iron-maia), or its home without a name. */
export function dropTrackerUrl(rsn: string | null): string {
  const name = rsn
    ?.toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  return name ? `${DROPTRACKER_URL}/players/${name}` : DROPTRACKER_URL
}
