import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  acceptSubmission,
  attachScreenshot,
  createSubmission,
  fetchOwnSubmissions,
  fetchReviewQueue,
  fetchTileHistory,
  holdSubmission,
  rejectSubmission,
  releaseSubmission,
  revertRejection,
  revertSubmission,
  revertToHold,
} from '../api/submissionsApi'
import type { ReviewStatus, SubmissionKind } from '../types'

const SUBMISSIONS_KEY = ['submissions'] as const
export const REVIEW_PAGE_SIZE = 25

export function useOwnSubmissions(eventId: string | null) {
  return useQuery({
    queryKey: [...SUBMISSIONS_KEY, 'own', eventId],
    queryFn: () => fetchOwnSubmissions(eventId!),
    enabled: Boolean(eventId),
  })
}

export function useSubmit() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: createSubmission,
    onSuccess: () => client.invalidateQueries({ queryKey: SUBMISSIONS_KEY }),
  })
}

export function useAttachScreenshot() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: attachScreenshot,
    onSuccess: () => client.invalidateQueries({ queryKey: SUBMISSIONS_KEY }),
  })
}

export function useReviewQueue(
  eventId: string | null,
  kind: SubmissionKind | null,
  status: ReviewStatus = 'pending',
  search = '',
  offset = 0,
) {
  const filters = [...SUBMISSIONS_KEY, 'review', eventId, kind, status, search.trim()]
  return useQuery({
    queryKey: [...filters, offset],
    queryFn: () => fetchReviewQueue(eventId!, kind, REVIEW_PAGE_SIZE, status, search, offset),
    enabled: Boolean(eventId),
    // Feature 095: the current page stays on screen while another page of the same list loads.
    placeholderData: (previous, previousQuery) =>
      previousQuery && filters.every((part, at) => previousQuery.queryKey[at] === part)
        ? previous
        : undefined,
  })
}

export function useTileHistory(submissionId: string | null, position?: number) {
  return useQuery({
    queryKey: [...SUBMISSIONS_KEY, 'tile-history', submissionId, position],
    queryFn: () => fetchTileHistory(submissionId!, position),
    enabled: Boolean(submissionId),
  })
}

/** Pending review count for the shell and overview (one tiny request). */
export function usePendingReviewCount(eventId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: [...SUBMISSIONS_KEY, 'review', eventId, 'count'],
    queryFn: () => fetchReviewQueue(eventId!, null, 1),
    enabled: enabled && Boolean(eventId),
    select: (queue) => queue.counts.pending,
  })
}

export function useReviewActions() {
  const client = useQueryClient()
  const refresh = () => client.invalidateQueries({ queryKey: SUBMISSIONS_KEY })
  return {
    accept: useMutation({
      mutationFn: ({ submissionId, position }: { submissionId: string; position?: number }) =>
        acceptSubmission(submissionId, position),
      onSuccess: refresh,
    }),
    reject: useMutation({ mutationFn: rejectSubmission, onSuccess: refresh }),
    revert: useMutation({ mutationFn: revertSubmission, onSuccess: refresh }),
    revertRejection: useMutation({ mutationFn: revertRejection, onSuccess: refresh }),
    hold: useMutation({ mutationFn: holdSubmission, onSuccess: refresh }),
    release: useMutation({ mutationFn: releaseSubmission, onSuccess: refresh }),
    revertToHold: useMutation({ mutationFn: revertToHold, onSuccess: refresh }),
  }
}
