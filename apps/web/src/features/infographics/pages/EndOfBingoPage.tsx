import ChevronLeftOutlinedIcon from '@mui/icons-material/ChevronLeftOutlined'
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { AppShell } from '../../../components/common/AppShell'
import { Badge } from '../../../components/ui/Badge'
import { useRanking } from '../../scoring/hooks/useScoring'
import { FixedImagesPart } from '../components/FixedImagesPart'
import { GpAmounts } from '../components/GpAmounts'
import { PagePart } from '../components/PagePart'
import { StatsPanel } from '../components/StatsPanel'
import { TeamLogos } from '../components/TeamLogos'
import { TileInfographicsPart } from '../components/TileInfographicsPart'
import { useInfographics } from '../hooks/useInfographics'

/** Everything an administrator prepares for the end of bingo page, one section per tab (127). */
export function EndOfBingoPage() {
  const { t } = useTranslation()
  const { eventId = '' } = useParams()
  const ranking = useRanking(eventId)
  const draft = ranking.data?.event_status === 'draft'
  const infographics = useInfographics(ranking.data && !draft ? eventId : null)
  const gpState =
    infographics.data?.gp_made.length || infographics.data?.gp_players.length ? (
      <Badge tone="success">{t('endOfBingo.gpForm.filled')}</Badge>
    ) : undefined
  return (
    <AppShell desktopPadding="md:px-8 md:pt-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 md:gap-4">
        <Link
          to="/admin/events"
          className="inline-flex min-h-8 items-center gap-0.5 self-start text-[13px] text-rs-gold-bright"
        >
          <ChevronLeftOutlinedIcon sx={{ fontSize: 18 }} aria-hidden="true" />
          {t('events.title')}
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex min-w-0 flex-1 basis-72 flex-col gap-1">
            <span className="break-words text-xs font-semibold uppercase tracking-[.18em] text-rs-gold">
              {ranking.data?.event_name ?? t('admin.title')}
            </span>
            <h1 className="m-0 font-display text-[23px] font-bold leading-[1.15] text-rs-gold-bright md:text-[30px]">
              {t('endOfBingo.title')}
            </h1>
            <span className="text-[13px] text-rs-muted md:text-sm">
              {t('endOfBingo.description')}
            </span>
          </div>
          {ranking.data && !draft && (
            <Link
              to={`/admin/events/${eventId}/end-of-bingo/preview`}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[3px] border border-rs-gold bg-rs-gold px-3.5 text-sm font-semibold text-rs-canvas hover:bg-rs-gold-bright max-md:w-full md:min-h-10"
            >
              <VisibilityOutlinedIcon fontSize="small" aria-hidden="true" />
              {t('endOfBingo.preview.open')}
            </Link>
          )}
        </div>
        {ranking.isLoading ? (
          <p role="status" className="text-rs-muted">
            {t('common.loading')}
          </p>
        ) : !ranking.data ? (
          <p role="alert">{t('common.apiError')}</p>
        ) : draft ? (
          <p className="m-0 rounded border border-rs-border bg-rs-surface p-8 text-center text-rs-muted">
            {t('endOfBingo.draft')}
          </p>
        ) : (
          <>
            <TeamLogos eventId={eventId} teams={ranking.data.teams} />
            <TileInfographicsPart eventId={eventId} teams={ranking.data.teams} />
            <div className="grid gap-3 md:grid-cols-2 md:gap-4">
              <PagePart
                title={t('podium.tabs.gp')}
                description={t('endOfBingo.gp')}
                state={gpState}
              >
                <GpAmounts
                  eventId={eventId}
                  teams={ranking.data.teams}
                  players={ranking.data.players}
                />
              </PagePart>
              <FixedImagesPart
                eventId={eventId}
                title={t('podium.tabs.honourable')}
                description={t('endOfBingo.honourable')}
                slots={[{ slot: 'honourable' }]}
              />
            </div>
            <FixedImagesPart
              eventId={eventId}
              title={t('podium.tabs.driest')}
              description={t('endOfBingo.driest')}
              slots={[
                { slot: 'driest_team', label: t('podium.driest.team') },
                { slot: 'driest_individual', label: t('podium.driest.individual') },
              ]}
            />
            <StatsPanel eventId={eventId} />
            <PagePart
              title={t('podium.tabs.contributors')}
              description={t('endOfBingo.contributors')}
              state={<Badge tone="info">{t('endOfBingo.automatic')}</Badge>}
            />
          </>
        )}
      </div>
    </AppShell>
  )
}
