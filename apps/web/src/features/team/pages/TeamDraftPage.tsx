import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AppShell } from '../../../components/common/AppShell'
import { InfoBanner } from '../../../components/ui/InfoBanner'
import { DraftBoard } from '../../draft/components/DraftBoard'
import { useCaptainDraft } from '../hooks/useCaptainDraft'

const LINK_CLASS = 'font-semibold text-rs-gold-bright'

/** Captains follow the draft read-only, from the saved teams (feature 081, FR-005). */
export function TeamDraftPage() {
  const { t } = useTranslation()
  const { event, signedIn, isCaptain, isLoading } = useCaptainDraft()
  const blocker = !signedIn
    ? t('teamHome.login')
    : !event
      ? t('draft.captain.noEvent')
      : !isCaptain
        ? t('draft.captain.notCaptain')
        : null
  return (
    <AppShell desktopPadding="md:px-8 md:pt-6">
      <div className="mx-auto flex max-w-[1400px] flex-col gap-3 md:gap-4">
        <div className="flex flex-col gap-1">
          {event && (
            <span className="text-[11px] font-semibold uppercase tracking-[.18em] text-rs-gold md:text-xs">
              {event.name}
            </span>
          )}
          <h1 className="m-0 font-display text-[24px] font-bold leading-[1.15] text-rs-gold-bright md:text-[30px]">
            {t('draft.captain.title')}
          </h1>
          <span className="text-[13px] text-rs-muted md:text-sm">
            {t('draft.captain.description')}
          </span>
        </div>
        {isLoading ? (
          <p role="status" className="text-rs-muted">
            {t('common.loading')}
          </p>
        ) : blocker || !event ? (
          <InfoBanner>
            {blocker}{' '}
            <Link to="/team" className={LINK_CLASS}>
              {t('draft.captain.back')}
            </Link>
          </InfoBanner>
        ) : (
          <div className="rounded border border-rs-border bg-rs-surface shadow-rs-panel">
            <DraftBoard event={event} actions={null} />
          </div>
        )}
      </div>
    </AppShell>
  )
}
