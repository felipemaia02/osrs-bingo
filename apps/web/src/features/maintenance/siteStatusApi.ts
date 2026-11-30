import { apiClient } from '../../lib/api'

export interface SiteStatus {
  maintenance: boolean
  message: string | null
  /** Seasonal look switched on by the API (feature 080). */
  christmas_theme: boolean
}

export async function fetchSiteStatus(): Promise<SiteStatus> {
  return (await apiClient.get<SiteStatus>('/status')).data
}
