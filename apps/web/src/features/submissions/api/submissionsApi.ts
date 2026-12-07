import { apiClient } from '../../../lib/api'
import type {
  OwnSubmissions,
  RejectPayload,
  ReviewQueue,
  ReviewStatus,
  Submission,
  SubmissionKind,
  SubmitPayload,
  TileHistory,
} from '../types'

export async function fetchOwnSubmissions(eventId: string): Promise<OwnSubmissions> {
  return (await apiClient.get<OwnSubmissions>(`/events/${eventId}/submissions/me`)).data
}

export async function createSubmission({
  eventId,
  payload,
}: {
  eventId: string
  payload: SubmitPayload
}): Promise<Submission> {
  const form = new FormData()
  form.append('kind', payload.kind)
  form.append('position', String(payload.position))
  if (payload.dropKey) form.append('drop_key', payload.dropKey)
  if (payload.note.trim()) form.append('note', payload.note.trim())
  // The field repeats once per image, in order (feature 093).
  payload.screenshots.forEach((file) => form.append('screenshot', file))
  if (payload.newDropConfirmed) form.append('new_drop_confirmed', 'true')
  // The client defaults to JSON; multipart lets the browser set the boundary.
  return (
    await apiClient.post<Submission>(`/events/${eventId}/submissions`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  ).data
}

/** The player's screenshot for a DropTracker drop that arrived without one (feature 057). */
export async function attachScreenshot({
  submissionId,
  screenshot,
}: {
  submissionId: string
  screenshot: File
}): Promise<Submission> {
  const form = new FormData()
  form.append('screenshot', screenshot)
  return (
    await apiClient.post<Submission>(`/submissions/${submissionId}/screenshot`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  ).data
}

export function screenshotUrl(submissionId: string, index = 0): string {
  const path = index ? `screenshots/${index}` : 'screenshot'
  return `${apiClient.defaults.baseURL}/submissions/${submissionId}/${path}`
}

/** Every image of a submission, in the order sent (feature 093). */
export function screenshotUrls(submission: Pick<Submission, 'id' | 'screenshot_count'>): string[] {
  const count = Math.max(submission.screenshot_count ?? 1, 1)
  return Array.from({ length: count }, (_, index) => screenshotUrl(submission.id, index))
}

export async function fetchReviewQueue(
  eventId: string,
  kind: SubmissionKind | null,
  limit: number,
  status: ReviewStatus = 'pending',
  search = '',
  offset = 0,
): Promise<ReviewQueue> {
  return (
    await apiClient.get<ReviewQueue>(`/admin/events/${eventId}/submissions`, {
      params: { status, kind: kind ?? undefined, limit, offset, q: search.trim() || undefined },
    })
  ).data
}

/** The team's other drops on the submission's tile, for the review (feature 035). */
/** `position`: another tile the drop fits, while the reviewer picks one (feature 110). */
export async function fetchTileHistory(
  submissionId: string,
  position?: number,
): Promise<TileHistory> {
  return (
    await apiClient.get<TileHistory>(`/admin/submissions/${submissionId}/tile-history`, {
      params: position === undefined ? undefined : { position },
    })
  ).data
}

export async function revertSubmission({
  submissionId,
  payload,
}: {
  submissionId: string
  payload: RejectPayload
}): Promise<Submission> {
  return (await apiClient.post<Submission>(`/admin/submissions/${submissionId}/revert`, payload))
    .data
}

/** Undoes a wrong rejection: the submission becomes accepted (feature 097). */
export async function revertRejection(submissionId: string): Promise<Submission> {
  return (await apiClient.post<Submission>(`/admin/submissions/${submissionId}/revert-rejection`))
    .data
}

/** `position`: the tile picked for a DropTracker drop that fits several (feature 110). */
export async function acceptSubmission(
  submissionId: string,
  position?: number,
): Promise<Submission> {
  const choice = position === undefined ? undefined : { position }
  return (await apiClient.post<Submission>(`/admin/submissions/${submissionId}/accept`, choice))
    .data
}

export async function rejectSubmission({
  submissionId,
  payload,
}: {
  submissionId: string
  payload: RejectPayload
}): Promise<Submission> {
  return (await apiClient.post<Submission>(`/admin/submissions/${submissionId}/reject`, payload))
    .data
}
