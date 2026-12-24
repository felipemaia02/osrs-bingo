import { apiClient } from '../../lib/api'

/** Same rules as the API (feature 125): formats with transparency, up to 5 MB. */
export const CHARACTER_TYPES = ['image/png', 'image/webp']
const MAX_CHARACTER_BYTES = 5 * 1024 * 1024

/** The translation key of what's wrong with a picked file, or null when it can be sent. */
export function characterFileError(file: File): string | null {
  if (!CHARACTER_TYPES.includes(file.type)) return 'profile.character.errors.type'
  if (file.size > MAX_CHARACTER_BYTES) return 'profile.character.errors.size'
  return null
}

/** `version` changes on every upload, so a replaced image is never read from the cache. */
function characterUrl(path: string, version: string): string {
  return `${apiClient.defaults.baseURL}${path}/character?v=${version}`
}

export const ownCharacterUrl = (version: string) => characterUrl('/profile/me', version)

export const userCharacterUrl = (userId: string, version: string) =>
  characterUrl(`/admin/users/${userId}`, version)

export const podiumCharacterUrl = (eventId: string, teamId: string, version: string) =>
  characterUrl(`/events/${eventId}/podium/${teamId}`, version)
