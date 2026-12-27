import { useTranslation } from 'react-i18next'
import { Badge } from '../../../components/ui/Badge'
import { useSession } from '../../auth/hooks/useSession'
import { EventSchedule } from '../../events/components/EventSchedule'
import type { BingoEvent } from '../../events/types'
import { useOwnTeamScore, usePodium } from '../../scoring/hooks/useScoring'
import type { PodiumTeam } from '../../scoring/types'
import { useOwnRegistration } from '../../teams/hooks/useTeams'
import { PodiumStage } from './finished/PodiumStage'
import { ResultLogos } from './finished/ResultLogos'
import { ResultTabs } from './finished/ResultTabs'
import { PreviewContext } from './finished/imageSource'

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

/** "Bingo finished": podium and results, for 7 days after the event ends (071, 125, 127).
 * `preview` is the same page for administrators, at any other moment. */
export function FinishedEventPodium({
  event,
  preview = false,
}: {
  event: BingoEvent
  preview?: boolean
}) {
  const { t } = useTranslation()
  const podium = usePodium(event.id, preview)
  if (!podium.data || !podium.data.teams.length) return null
  const teams = podium.data.teams
  const confirmed = podium.data.final && Boolean(podium.data.finished_at)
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
        <Badge tone={confirmed ? 'success' : 'gold'}>
          {t(confirmed ? 'podium.final' : 'podium.provisional')}
        </Badge>
      </div>
      <PreviewContext.Provider value={preview}>
        <ResultLogos podium={podium.data}>
          <PodiumStage eventId={event.id} teams={teams} />
          {/* Personal to each visitor, so it has no preview. */}
          {!preview && <OwnResult event={event} podium={teams} />}
          <ResultTabs podium={podium.data} />
        </ResultLogos>
      </PreviewContext.Provider>
    </section>
  )
}
