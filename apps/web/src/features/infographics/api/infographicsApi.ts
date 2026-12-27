import { apiClient } from '../../../lib/api'
import type {
  EventInfographics,
  FixedImage,
  FixedSlot,
  TeamLogo,
  TileInfographic,
  TitledImage,
} from '../types'

const baseUrl = (eventId: string) => `/admin/events/${eventId}/infographics`
const MULTIPART = { headers: { 'Content-Type': 'multipart/form-data' } }

export async function fetchInfographics(eventId: string): Promise<EventInfographics> {
  return (await apiClient.get<EventInfographics>(baseUrl(eventId))).data
}

/** Adds or replaces a team's infographic on a tile. */
export async function uploadTileInfographic(input: {
  eventId: string
  teamId: string
  position: number
  image: File
}): Promise<TileInfographic> {
  const form = new FormData()
  form.append('image', input.image)
  const url = `${baseUrl(input.eventId)}/tiles/${input.teamId}/${input.position}`
  return (await apiClient.post<TileInfographic>(url, form, MULTIPART)).data
}

/** Adds or replaces the only image of a place of the page. */
export async function uploadFixedImage(input: {
  eventId: string
  slot: FixedSlot
  image: File
}): Promise<FixedImage> {
  const form = new FormData()
  form.append('image', input.image)
  const url = `${baseUrl(input.eventId)}/fixed/${input.slot}`
  return (await apiClient.post<FixedImage>(url, form, MULTIPART)).data
}

/** Adds or replaces a team's logo. */
export async function uploadTeamLogo(input: {
  eventId: string
  teamId: string
  image: File
}): Promise<TeamLogo> {
  const form = new FormData()
  form.append('image', input.image)
  const url = `${baseUrl(input.eventId)}/logos/${input.teamId}`
  return (await apiClient.post<TeamLogo>(url, form, MULTIPART)).data
}

/** Team id -> GP; null takes the team's amount off the page. */
export async function saveGpMade(input: {
  eventId: string
  amounts: Record<string, number | null>
}): Promise<EventInfographics> {
  const url = `${baseUrl(input.eventId)}/gp`
  return (await apiClient.put<EventInfographics>(url, { amounts: input.amounts })).data
}

/** Replaces what each player made; an empty list takes the table off the page. */
export async function saveGpPlayers(input: {
  eventId: string
  players: {
    name: string
    team_id: string | null
    player_id: string | null
    amount: number
    items: { name: string; quantity: number; amount: number }[]
  }[]
}): Promise<EventInfographics> {
  const url = `${baseUrl(input.eventId)}/gp/players`
  return (await apiClient.put<EventInfographics>(url, { players: input.players })).data
}

/** Adds a stat, or changes the one with `id`; a change can keep its images. */
export async function saveTitledImage(input: {
  eventId: string
  id: string | null
  title: string
  image: File | null
  card: File | null
}): Promise<TitledImage> {
  const form = new FormData()
  form.append('title', input.title)
  if (input.image) form.append('image', input.image)
  if (input.card) form.append('card', input.card)
  const url = `${baseUrl(input.eventId)}/images`
  const response = input.id
    ? await apiClient.put<TitledImage>(`${url}/${input.id}`, form, MULTIPART)
    : await apiClient.post<TitledImage>(url, form, MULTIPART)
  return response.data
}

export async function reorderTitledImages(input: {
  eventId: string
  ids: string[]
}): Promise<EventInfographics> {
  const url = `${baseUrl(input.eventId)}/images/order`
  return (await apiClient.put<EventInfographics>(url, { ids: input.ids })).data
}

export async function removeInfographic(input: { eventId: string; id: string }): Promise<void> {
  await apiClient.delete(`${baseUrl(input.eventId)}/${input.id}`)
}
