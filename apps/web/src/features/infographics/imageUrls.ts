import { apiClient } from '../../lib/api'
import type { TitledImage } from './types'

type Versioned = { id: string; version: string }

/** Public, while the podium is. */
export const podiumInfographicUrl = (eventId: string, { id, version }: Versioned) =>
  `${apiClient.defaults.baseURL}/events/${eventId}/podium/infographics/${id}?v=${version}`

export const adminInfographicUrl = (eventId: string, { id, version }: Versioned) =>
  `${apiClient.defaults.baseURL}/admin/events/${eventId}/infographics/${id}/image?v=${version}`

/** The image of a stat's box: its own or, without one, the infographic. */
export const statCard = ({ id, version, card_version }: TitledImage) => ({
  id,
  version: card_version ?? version,
})
