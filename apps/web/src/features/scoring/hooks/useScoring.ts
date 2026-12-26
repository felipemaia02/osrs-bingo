import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  addAdjustment,
  fetchAdjustments,
  fetchOwnTeamScore,
  fetchPodium,
  fetchPodiumPreview,
  fetchRanking,
  fetchTeamScore,
  removeAdjustment,
} from '../api/scoringApi'

const SCORING_KEY = ['scoring'] as const

/** The viewer's own team score; players without a team get a 403 and see no progress.
 * `refreshMs` re-reads it while a page stays open (team page, feature 050). */
export function useOwnTeamScore(eventId: string | null, enabled: boolean, refreshMs?: number) {
  return useQuery({
    queryKey: [...SCORING_KEY, 'own', eventId],
    queryFn: () => fetchOwnTeamScore(eventId!),
    enabled: enabled && Boolean(eventId),
    refetchInterval: refreshMs,
    retry: false,
  })
}

export function useTeamScore(eventId: string, teamId: string) {
  return useQuery({
    queryKey: [...SCORING_KEY, 'team', eventId, teamId],
    queryFn: () => fetchTeamScore(eventId, teamId),
  })
}

export function usePodium(eventId: string | null, preview = false) {
  return useQuery({
    queryKey: [...SCORING_KEY, 'podium', eventId, preview],
    queryFn: () => (preview ? fetchPodiumPreview : fetchPodium)(eventId!),
    enabled: Boolean(eventId),
    retry: false,
  })
}

/** Every team's board progress at once, for the admin tiles × teams matrix (077). */
export function useTeamScores(eventId: string, teamIds: string[]) {
  return useQueries({
    queries: teamIds.map((teamId) => ({
      queryKey: [...SCORING_KEY, 'team', eventId, teamId],
      queryFn: () => fetchTeamScore(eventId, teamId),
    })),
  })
}

export function useRanking(eventId: string | null) {
  return useQuery({
    queryKey: [...SCORING_KEY, 'ranking', eventId],
    queryFn: () => fetchRanking(eventId!),
    enabled: Boolean(eventId),
  })
}

/** A team's manual progress (feature 114). */
export function useAdjustments(eventId: string, teamId: string) {
  return useQuery({
    queryKey: [...SCORING_KEY, 'adjustments', eventId, teamId],
    queryFn: () => fetchAdjustments(eventId, teamId),
  })
}

/** Adding or removing manual progress moves scores, ranking and the list: all refresh. */
export function useAdjustmentActions() {
  const client = useQueryClient()
  const refresh = () => client.invalidateQueries({ queryKey: SCORING_KEY })
  return {
    add: useMutation({ mutationFn: addAdjustment, onSuccess: refresh }),
    remove: useMutation({ mutationFn: removeAdjustment, onSuccess: refresh }),
  }
}
