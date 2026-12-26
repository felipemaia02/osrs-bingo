import { AxiosError } from 'axios'

const TOO_MANY_REQUESTS = 429

const ERROR_KEYS: Record<string, string> = {
  'Infographic must be a PNG, JPEG or WebP image': 'infographics.problems.type',
  'Infographic is too large': 'infographics.problems.size',
  'Too many images': 'infographics.errors.tooMany',
  'The images changed: reload the page': 'infographics.errors.outdated',
}

export function infographicErrorKey(error: unknown): string {
  const detail = error instanceof AxiosError ? error.response?.data?.detail : null
  return (typeof detail === 'string' && ERROR_KEYS[detail]) || 'common.apiError'
}

export function isRateLimited(error: unknown): boolean {
  return error instanceof AxiosError && error.response?.status === TOO_MANY_REQUESTS
}
