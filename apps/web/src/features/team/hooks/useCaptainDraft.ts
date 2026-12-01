import { useSession } from '../../auth/hooks/useSession'
import { useEvents } from '../../events/hooks/useEvents'
import { useOwnRegistration } from '../../teams/hooks/useTeams'

const DRAFT_VIEW_STATUSES = ['draft', 'active'] as const

/** The event whose draft the user may follow as captain (feature 081, FR-005): the event
 * being drafted, else the running one. */
export function useCaptainDraft() {
  const session = useSession()
  const events = useEvents([...DRAFT_VIEW_STATUSES])
  const event =
    DRAFT_VIEW_STATUSES.map((status) =>
      events.data?.find((candidate) => candidate.status === status),
    ).find(Boolean) ?? null
  const registration = useOwnRegistration(event?.id ?? '', event ? session.data?.id : undefined)
  const own = registration.data
  return {
    event,
    signedIn: Boolean(session.data),
    isCaptain: own?.status === 'approved' && own.role === 'captain',
    isLoading:
      session.isLoading ||
      events.isLoading ||
      (Boolean(event && session.data) && registration.isLoading),
  }
}
