import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  addTitledImage,
  fetchInfographics,
  removeInfographic,
  renameTitledImage,
  reorderTitledImages,
  uploadTileInfographic,
} from '../api/infographicsApi'

const infographicsKey = (eventId: string) => ['infographics', eventId] as const

export function useInfographics(eventId: string | null) {
  return useQuery({
    queryKey: infographicsKey(eventId ?? ''),
    queryFn: () => fetchInfographics(eventId!),
    enabled: Boolean(eventId),
  })
}

/** Re-reads the uploaded images, here and on the podium. */
export function useRefreshInfographics(eventId: string) {
  const client = useQueryClient()
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: infographicsKey(eventId) }),
      client.invalidateQueries({ queryKey: ['scoring', 'podium', eventId] }),
    ])
}

export function useInfographicMutations(eventId: string) {
  const onSuccess = useRefreshInfographics(eventId)
  return {
    saveTile: useMutation({ mutationFn: uploadTileInfographic, onSuccess }),
    add: useMutation({ mutationFn: addTitledImage, onSuccess }),
    rename: useMutation({ mutationFn: renameTitledImage, onSuccess }),
    reorder: useMutation({ mutationFn: reorderTitledImages, onSuccess }),
    remove: useMutation({ mutationFn: removeInfographic, onSuccess }),
  }
}
