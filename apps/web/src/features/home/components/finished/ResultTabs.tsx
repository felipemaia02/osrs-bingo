import { useId, useState, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { GpCards } from '../../../infographics/components/GpCards'
import type { FixedSlot } from '../../../infographics/types'
import type { Podium } from '../../../scoring/types'
import { DriestMoments } from './DriestMoments'
import { FinishedBoard } from './FinishedBoard'
import { InterestingStats } from './InterestingStats'
import { PlayerGpTable } from './PlayerGpTable'
import { PointContributors } from './PointContributors'
import { ResultImage } from './ResultImage'
import { ResultPanel } from './ResultPanel'
import { useResultImages } from './imageSource'

type ResultTab = 'board' | 'gp' | 'contributors' | 'honourable' | 'driest' | 'stats'

const STEP_OF_KEY: Record<string, number | undefined> = { ArrowLeft: -1, ArrowRight: 1 }

/** The results below the podium, one tab each; one without content doesn't show (127). */
export function ResultTabs({ podium }: { podium: Podium }) {
  const { t } = useTranslation()
  const id = useId()
  const eventId = podium.event_id
  const { imageUrl } = useResultImages(eventId)
  const [chosen, setChosen] = useState<ResultTab>('board')
  const fixed = (slot: FixedSlot) => podium.fixed.find((image) => image.slot === slot)
  const logoUrl = (teamId: string) => {
    const logo = podium.logos.find((item) => item.team_id === teamId)
    return logo && imageUrl(logo)
  }
  const honourable = fixed('honourable')
  const team = fixed('driest_team')
  const individual = fixed('driest_individual')
  const content: Record<ResultTab, ReactNode> = {
    board: (
      <FinishedBoard eventId={eventId} teams={podium.teams} infographics={podium.infographics} />
    ),
    gp: (podium.gp_made.length > 0 || podium.gp_players.length > 0) && (
      <ResultPanel title={t('podium.tabs.gp')} description={t('podium.gpHint')}>
        {podium.gp_made.length > 0 && (
          <GpCards teams={podium.teams} amounts={podium.gp_made} logoUrl={logoUrl} />
        )}
        {podium.gp_players.length > 0 && (
          <PlayerGpTable eventId={eventId} teams={podium.teams} players={podium.gp_players} />
        )}
      </ResultPanel>
    ),
    contributors: podium.contributors.some((row) => row.contribution > 0) && (
      <PointContributors
        eventId={eventId}
        teams={podium.teams}
        contributors={podium.contributors}
      />
    ),
    honourable: honourable && (
      <ResultPanel title={t('podium.tabs.honourable')} description={t('podium.honourableHint')}>
        <ResultImage src={imageUrl(honourable)} alt={t('podium.tabs.honourable')} />
      </ResultPanel>
    ),
    driest: (team || individual) && (
      <DriestMoments eventId={eventId} team={team} individual={individual} />
    ),
    stats: podium.images.length > 0 && <InterestingStats eventId={eventId} stats={podium.images} />,
  }
  const tabs = (Object.keys(content) as ResultTab[]).filter((tab) => content[tab])
  // An image removed while the page is open can take its tab away.
  const current = tabs.includes(chosen) ? chosen : 'board'

  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = STEP_OF_KEY[event.key]
    if (!step) return
    event.preventDefault()
    const next = tabs[(tabs.indexOf(current) + step + tabs.length) % tabs.length]
    setChosen(next)
    document.getElementById(`${id}-${next}`)?.focus()
  }

  if (tabs.length === 1) return content.board
  return (
    <div className="flex flex-col gap-4">
      <div
        role="tablist"
        aria-label={t('podium.tabs.label')}
        onKeyDown={move}
        className="flex flex-wrap gap-x-2 gap-y-1.5 border-b border-rs-border max-md:gap-x-1.5 md:gap-y-0"
      >
        {tabs.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            id={`${id}-${tab}`}
            aria-selected={tab === current}
            aria-controls={`${id}-panel`}
            tabIndex={tab === current ? 0 : -1}
            onClick={() => setChosen(tab)}
            className={`-mb-px min-h-11 rounded-t border px-3 py-2 text-sm font-semibold max-md:flex-[1_1_45%] md:min-h-12 md:px-4 md:text-base ${
              tab === current
                ? 'border-rs-gold border-b-rs-surface bg-rs-raised text-rs-gold-bright'
                : 'border-rs-border bg-rs-inset text-rs-muted hover:text-rs-text'
            }`}
          >
            {t(`podium.tabs.${tab}`)}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${current}`}>
        {content[current]}
      </div>
    </div>
  )
}
