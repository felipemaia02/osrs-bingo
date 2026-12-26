import { apiClient } from '../../../lib/api'
import type { EventInfographics, TileInfographic, TitledImage } from '../types'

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

export async function addTitledImage(input: {
  eventId: string
  title: string
  image: File
}): Promise<TitledImage> {
  const form = new FormData()
  form.append('title', input.title)
  form.append('image', input.image)
  return (await apiClient.post<TitledImage>(`${baseUrl(input.eventId)}/images`, form, MULTIPART))
    .data
}

export async function renameTitledImage(input: {
  eventId: string
  id: string
  title: string
}): Promise<TitledImage> {
  const url = `${baseUrl(input.eventId)}/${input.id}`
  return (await apiClient.patch<TitledImage>(url, { title: input.title })).data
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
