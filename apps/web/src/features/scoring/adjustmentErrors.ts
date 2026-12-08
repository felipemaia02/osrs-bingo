import { AxiosError } from 'axios'

const ERROR_KEYS: Record<string, string> = {
  'This team already completed this tile': 'ranking.adjust.errors.complete',
  "That player isn't on this team": 'ranking.adjust.errors.player',
  'Progress can only be added or removed while the event is active': 'ranking.adjust.errors.closed',
}

/** The message for a failed manual progress change (feature 114). */
export function adjustmentErrorKey(error: unknown): string {
  const detail = error instanceof AxiosError ? error.response?.data?.detail : null
  return (typeof detail === 'string' && ERROR_KEYS[detail]) || 'common.apiError'
}
