import { AxiosError } from 'axios'
import type { AutomaticTwin } from './types'

const AUTOMATIC_DROP_EXISTS = 'DropTracker already sent this drop'

const ERROR_KEYS: Record<string, string> = {
  'Submissions are only open while the event is active': 'submissions.errors.notActive',
  'Only approved players with a team can submit': 'submissions.errors.notEligible',
  'Board position not found': 'submissions.errors.position',
  'This item is not accepted by this card': 'submissions.errors.drop',
  'Choose the item you got': 'submissions.errors.dropRequired',
  "Send this card's pre-verification first": 'submissions.errors.preverificationRequired',
  "This card doesn't require pre-verification": 'submissions.errors.preverificationNotNeeded',
  'A pre-verification for this card is already pending or accepted':
    'submissions.errors.preverificationExists',
  "Accept this player's pre-verification for the card first":
    'submissions.errors.preverificationNotAccepted',
  'Submission already reviewed': 'submissions.errors.alreadyReviewed',
  'This is your own submission — another admin reviews it': 'review.ownSubmission',
  'Submissions can only be reviewed for active or finished events':
    'submissions.errors.reviewClosed',
  'Screenshot must be a PNG, JPEG or WebP image': 'submissions.errors.imageType',
  'Screenshot is too large': 'submissions.errors.imageSize',
  'Request body too large': 'submissions.errors.imageSize',
  'Too many screenshots': 'submissions.errors.tooManyScreenshots',
  'Screenshots are too large together': 'submissions.errors.screenshotsTooLarge',
  'Send at least one screenshot': 'submissions.errors.screenshotRequired',
  'Screenshot storage is unavailable': 'submissions.errors.storage',
  'This submission already has a screenshot': 'submissions.errors.screenshotExists',
  'Only accepted submissions can be reverted': 'submissions.errors.notAccepted',
  'Accepted submissions can only be reverted while the event is active':
    'submissions.errors.revertClosed',
  'Only rejected submissions can be accepted again': 'submissions.errors.notRejected',
  'Rejected submissions can only be accepted again while the event is active':
    'submissions.errors.revertRejectionClosed',
  'The player already has another pending or accepted pre-verification for this card':
    'submissions.errors.preverificationTaken',
  'This item is no longer on this card': 'review.dropRemoved',
  'Your team already completed this tile': 'submissions.errors.tileComplete',
}

export function submissionErrorKey(error: unknown): string {
  const detail = error instanceof AxiosError ? error.response?.data?.detail : null
  return (typeof detail === 'string' && ERROR_KEYS[detail]) || 'common.apiError'
}

/** The DropTracker drop a manual submission would repeat, when the API asked (feature 099). */
export function automaticTwinOf(error: unknown): AutomaticTwin | null {
  if (!(error instanceof AxiosError)) return null
  const body = error.response?.data
  return body?.detail === AUTOMATIC_DROP_EXISTS && body.automatic ? body.automatic : null
}
