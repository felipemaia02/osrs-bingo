import { useTranslation } from 'react-i18next'
import { Badge } from '../../../components/ui/Badge'
import { useSession } from '../../auth/hooks/useSession'
import { EventSchedule } from '../../events/components/EventSchedule'
import type { BingoEvent } from '../../events/types'
import { useOwnTeamScore, usePodium } from '../../scoring/hooks/useScoring'
import type { PodiumTeam } from '../../scoring/types'
import { useOwnRegistration } from '../../teams/hooks/useTeams'
import { FinishedBoard } from './finished/FinishedBoard'
import { OtherImages } from './finished/OtherImages'
import { PodiumStage } from './finished/PodiumStage'

/** The viewer's own final result, when they played (071 FR-003). */
function OwnResult({ event, podium }: { event: BingoEvent; podium: PodiumTeam[] }) {
  const { t, i18n } = useTranslation()
  const session = useSession()
  const registration = useOwnRegistration(event.id, session.data?.id)
  const own = registration.data
  const onTeam = own?.status === 'approved' && Boolean(own.team_id)
  const score = useOwnTeamScore(event.id, onTeam)
  if (!score.data) return null
  const place = podium.find((team) => team.team_id === score.data.team_id)
  const total = new Intl.NumberFormat(i18n.language).format(score.data.total)
  return (
    <p className="m-0 text-sm">
      {place
        ? t('podium.yourPlace', {
            team: score.data.team_name,
            place: t('ranking.place', { count: place.position, ordinal: true }),
            total,
          })
        : t('podium.yourTotal', { team: score.data.team_name, total })}
    </p>
  )
}

/** "Bingo finished": podium and board by team, for 7 days after the event ends (071, 125). */
export function FinishedEventPodium({ event }: { event: BingoEvent }) {
  const { t } = useTranslation()
  const podium = usePodium(event.id)
  if (!podium.data || !podium.data.teams.length) return null
  const teams = podium.data.teams
  return (
    <section
      aria-labelledby="home-podium"
      className="flex flex-col gap-5 rounded border border-rs-gold bg-rs-surface p-4 md:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <span className="text-[11px] font-semibold uppercase tracking-[.18em] text-rs-gold md:text-xs">
            {t('podium.eyebrow')}
          </span>
          <h2
            id="home-podium"
            className="m-0 font-display text-xl font-bold text-rs-gold-bright md:text-2xl"
          >
            {podium.data.event_name}
          </h2>
          <EventSchedule event={event} />
        </div>
        <Badge tone={podium.data.final ? 'success' : 'gold'}>
          {t(podium.data.final ? 'podium.final' : 'podium.provisional')}
        </Badge>
      </div>
      <PodiumStage eventId={event.id} teams={teams} />
      <OwnResult event={event} podium={teams} />
      <FinishedBoard eventId={event.id} teams={teams} infographics={podium.data.infographics} />
      <OtherImages eventId={event.id} images={podium.data.images} />
    </section>
  )
}
