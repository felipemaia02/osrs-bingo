import { useTranslation } from 'react-i18next'
import { useParams } from 'react-router-dom'
import { InfoBanner } from '../../../components/ui/InfoBanner'
import { useEvents } from '../../events/hooks/useEvents'
import { FinishedEventPodium } from '../../home/components/FinishedEventPodium'
import { usePodium } from '../../scoring/hooks/useScoring'

/** The home page's own result section, inside the preview's frame (127 FR-008). */
export function EndOfBingoPreviewContent() {
  const { t } = useTranslation()
  const { eventId = '' } = useParams()
  const events = useEvents()
  const podium = usePodium(eventId, true)
  const event = events.data?.find((candidate) => candidate.id === eventId)
  return (
    <main className="min-h-screen bg-rs-canvas px-4 py-4 text-rs-text md:px-8 md:py-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-3 md:gap-4">
        {events.isLoading || podium.isLoading ? (
          <p role="status" className="text-rs-muted">
            {t('common.loading')}
          </p>
        ) : !event || !podium.data ? (
          <p role="alert">{t('common.apiError')}</p>
        ) : !podium.data.teams.length ? (
          <p className="text-rs-muted">{t('endOfBingo.preview.noTeams')}</p>
        ) : (
          <>
            {!podium.data.finished_at && (
              <InfoBanner>{t('endOfBingo.preview.notFinal')}</InfoBanner>
            )}
            <FinishedEventPodium event={event} preview />
          </>
        )}
      </div>
    </main>
  )
}
