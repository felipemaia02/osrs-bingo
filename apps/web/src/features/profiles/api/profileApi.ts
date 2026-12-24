import { apiClient } from '../../../lib/api'
import type { AccountAction, Member, Preferences, Profile } from '../types'

const PROFILE_URL = '/profile/me'

export async function fetchProfile(): Promise<Profile> {
  return (await apiClient.get<Profile>(PROFILE_URL)).data
}

export async function savePreferences(preferences: Preferences): Promise<Profile> {
  return (await apiClient.patch<Profile>(`${PROFILE_URL}/preferences`, preferences)).data
}

export async function addAccount(rsn: string): Promise<Profile> {
  return (await apiClient.post<Profile>(`${PROFILE_URL}/accounts`, { rsn })).data
}

export async function runAccountAction({
  accountId,
  action,
}: {
  accountId: string
  action: AccountAction
}): Promise<Profile> {
  const url = `${PROFILE_URL}/accounts/${accountId}`
  if (action === 'remove') return (await apiClient.delete<Profile>(url)).data
  return (await apiClient.post<Profile>(`${url}/${action}`)).data
}

/** The account changed its RSN in game (feature 115). */
export async function renameAccount({
  accountId,
  rsn,
}: {
  accountId: string
  rsn: string
}): Promise<Profile> {
  return (await apiClient.post<Profile>(`${PROFILE_URL}/accounts/${accountId}/rename`, { rsn }))
    .data
}

/** Adds or replaces the player's character image (feature 125). */
export async function uploadCharacter(image: File): Promise<Profile> {
  const form = new FormData()
  form.append('image', image)
  return (
    await apiClient.post<Profile>(`${PROFILE_URL}/character`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  ).data
}

export async function removeCharacter(): Promise<Profile> {
  return (await apiClient.delete<Profile>(`${PROFILE_URL}/character`)).data
}

export async function searchMembers(search: string): Promise<Member[]> {
  return (await apiClient.get<Member[]>('/profile/members', { params: { search } })).data
}
