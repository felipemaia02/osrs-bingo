import { apiClient } from '../../../lib/api'
import type { CurrentUser } from '../../auth/api/authApi'

/** A directory row: the user plus their main RSN from the profile (feature 055). */
export interface DirectoryUser extends CurrentUser {
  rsn?: string | null
  /** Set when the user has a character image (feature 125). */
  character_version?: string | null
}

export interface UserDirectory {
  items: DirectoryUser[]
  total: number
  offset: number
  limit: number
  admin_count: number
}

export const fetchUsers = async (search: string, offset: number, limit: number) =>
  (await apiClient.get<UserDirectory>('/admin/users', { params: { search, offset, limit } })).data

export const changeRole = async ({ userId, isAdmin }: { userId: string; isAdmin: boolean }) =>
  (await apiClient.patch<CurrentUser>(`/admin/users/${userId}/role`, { is_admin: isAdmin })).data

/** Adds or replaces a player's character image for them (feature 129). */
export const uploadUserCharacter = async ({ userId, image }: { userId: string; image: File }) => {
  const form = new FormData()
  form.append('image', image)
  return (
    await apiClient.post<DirectoryUser>(`/admin/users/${userId}/character`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
  ).data
}

/** Takes down an inappropriate character image (feature 125). */
export const removeUserCharacter = async (userId: string) => {
  await apiClient.delete(`/admin/users/${userId}/character`)
}

/** Current administrators, e.g. to record who received a buy-in (feature 023). */
export const fetchAdministrators = async () =>
  (await apiClient.get<CurrentUser[]>('/admin/administrators')).data
