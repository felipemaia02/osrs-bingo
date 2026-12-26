import { createContext, useContext } from 'react'
import { adminInfographicUrl, podiumInfographicUrl } from '../../../infographics/imageUrls'
import { podiumCharacterUrl } from '../../../profiles/characterImage'

/** True in the administrators' preview, whose images can't be public yet (127 FR-008). */
export const PreviewContext = createContext(false)

/** Addresses of the page's images: public ones, or the administrators' in the preview. */
export function useResultImages(eventId: string) {
  const preview = useContext(PreviewContext)
  return {
    imageUrl: (image: { id: string; version: string }) =>
      preview ? adminInfographicUrl(eventId, image) : podiumInfographicUrl(eventId, image),
    characterUrl: (playerId: string, version: string) =>
      podiumCharacterUrl(eventId, playerId, version, preview),
  }
}
