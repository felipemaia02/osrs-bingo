import { apiClient } from '../../lib/api'

type Versioned = { id: string; version: string }

/** Public, while the podium is. */
export const podiumInfographicUrl = (eventId: string, { id, version }: Versioned) =>
  `${apiClient.defaults.baseURL}/events/${eventId}/podium/infographics/${id}?v=${version}`

export const adminInfographicUrl = (eventId: string, { id, version }: Versioned) =>
  `${apiClient.defaults.baseURL}/admin/events/${eventId}/infographics/${id}/image?v=${version}`
