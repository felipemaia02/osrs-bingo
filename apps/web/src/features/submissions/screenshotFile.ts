const MAX_SCREENSHOT_BYTES = 5 * 1024 * 1024
export const ACCEPTED_SCREENSHOT_TYPES = ['image/png', 'image/jpeg', 'image/webp']
/** Several screenshots in one submission (feature 093); the API applies the same limits. */
export const MAX_SCREENSHOTS = 10
const MAX_TOTAL_SCREENSHOT_BYTES = 25 * 1024 * 1024

/** The translation key of what's wrong with a picked file, or null when it can be sent. */
export function screenshotFileError(file: File): string | null {
  if (!ACCEPTED_SCREENSHOT_TYPES.includes(file.type)) return 'submissions.errors.imageType'
  if (file.size > MAX_SCREENSHOT_BYTES) return 'submissions.errors.imageSize'
  return null
}

/** The translation key of what's wrong with a submission's set of files, or null. */
export function screenshotsError(files: File[]): string | null {
  if (files.length > MAX_SCREENSHOTS) return 'submissions.errors.tooManyScreenshots'
  const total = files.reduce((sum, file) => sum + file.size, 0)
  if (total > MAX_TOTAL_SCREENSHOT_BYTES) return 'submissions.errors.screenshotsTooLarge'
  return null
}
