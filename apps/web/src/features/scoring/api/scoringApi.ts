import { apiClient } from '../../../lib/api'
import type {
  Podium,
  ProgressAdjustment,
  ProgressAdjustmentPayload,
  Ranking,
  TeamScore,
} from '../types'

export async function fetchOwnTeamScore(eventId: string): Promise<TeamScore> {
  return (await apiClient.get<TeamScore>(`/events/${eventId}/score/me`)).data
}

/** Any team's board progress, for admins (feature 058). */
export async function fetchTeamScore(eventId: string, teamId: string): Promise<TeamScore> {
  return (await apiClient.get<TeamScore>(`/admin/events/${eventId}/teams/${teamId}/score`)).data
}

/** Public podium (071); 404 outside the 7 days after the event finished. */
export async function fetchPodium(eventId: string): Promise<Podium> {
  return (await apiClient.get<Podium>(`/events/${eventId}/podium`)).data
}

/** The same answer for administrators, at any moment past the draft (feature 127). */
export async function fetchPodiumPreview(eventId: string): Promise<Podium> {
  return (await apiClient.get<Podium>(`/admin/events/${eventId}/podium`)).data
}

export async function fetchRanking(eventId: string): Promise<Ranking> {
  return (await apiClient.get<Ranking>(`/admin/events/${eventId}/ranking`)).data
}

/** A team's manual progress, newest first (feature 114). */
export async function fetchAdjustments(
  eventId: string,
  teamId: string,
): Promise<ProgressAdjustment[]> {
  return (
    await apiClient.get<ProgressAdjustment[]>(
      `/admin/events/${eventId}/teams/${teamId}/adjustments`,
    )
  ).data
}

export async function addAdjustment({
  eventId,
  teamId,
  payload,
}: {
  eventId: string
  teamId: string
  payload: ProgressAdjustmentPayload
}): Promise<ProgressAdjustment> {
  return (
    await apiClient.post<ProgressAdjustment>(
      `/admin/events/${eventId}/teams/${teamId}/adjustments`,
      payload,
    )
  ).data
}

export async function removeAdjustment(adjustmentId: string): Promise<ProgressAdjustment> {
  return (await apiClient.post<ProgressAdjustment>(`/admin/adjustments/${adjustmentId}/remove`))
    .data
}
