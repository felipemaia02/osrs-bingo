import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { AppShell } from '../../../components/common/AppShell'
import { InfoBanner } from '../../../components/ui/InfoBanner'
import { SegmentedControl } from '../../../components/ui/SegmentedControl'
import { useIsDesktop } from '../../../hooks/useIsDesktop'
import { useSession } from '../../auth/hooks/useSession'
import { usePublicBoard } from '../../boards/hooks/useBoards'
import { useEvents } from '../../events/hooks/useEvents'
import type { BingoEvent } from '../../events/types'
import { shapeOf, type BoardShape } from '../../boards/draft'
import type { BoardPosition } from '../../boards/types'
import { boardToTiles, isFiltering, matchTile } from '../boardTiles'
import { BingoBoard } from '../components/BingoBoard'
import { DropTrackerNotice } from '../components/DropTrackerNotice'
import { BoardToolbar, MobileSearch } from '../components/BoardToolbar'
import { EventHeader, MobileEventSummary } from '../components/EventHeader'
import { HelpDialog } from '../components/HelpDialog'
import { MiniMap } from '../components/MiniMap'
import { TileDetailPanel } from '../components/TileDetailPanel'
import { MobileTileDetail } from '../components/MobileTileDetail'
import { TileList } from '../components/TileList'
import { TeamActivityButton } from '../components/TeamActivityButton'
import { TileWorkersSection } from '../components/TileWorkersSection'
import { useBoardView } from '../hooks/useBoardView'
import { useHideCompleted } from '../hooks/useHideCompleted'
import {
  HiddenCompletedNote,
  HideCompletedToggle,
  type HideCompletedControl,
} from '../components/HideCompleted'
import { useTeamActivity } from '../hooks/useTileActivity'
import { useProgressReason } from '../hooks/useProgressReason'
import { useFilterSummary, type FilterSummary } from '../hooks/useFilterSummary'
import { useTierOptions } from '../hooks/useTierOptions'
import { BoardSubmitButton } from '../../submissions/components/BoardSubmitButton'
import { useOwnSubmissions } from '../../submissions/hooks/useSubmissions'
import { preverificationStates } from '../../submissions/preverification'
import { TeamScorePanel } from '../../scoring/components/TeamScorePanel'
import { useOwnTeamScore } from '../../scoring/hooks/useScoring'
import { useOwnRegistration } from '../../teams/hooks/useTeams'
import type { TeamScore } from '../../scoring/types'
import type { TierFilter, Tile, TileMatch } from '../types'

interface BoardState {
  tiles: Tile[]
  rowBonus: number | null
  columnBonus: number | null
  /** The viewer's own team score; null for visitors and players without a team. */
  score: TeamScore | null
  /** Rows and columns of the published board (feature 089). */
  shape: BoardShape
  positions: BoardPosition[]
  matches: Map<string, TileMatch> | null
  summary: FilterSummary | null
  search: string
  setSearch: (value: string) => void
  tier: TierFilter
  setTier: (tier: TierFilter) => void
  selected: Tile | null
  setSelectedId: (id: string | null) => void
  /** Tiles the player sees: completed ones leave when hidden (feature 118). */
  visibleTiles: Tile[]
  hiddenIds: ReadonlySet<string>
  /** null without a team score: nothing is known to be completed. */
  hideCompleted: HideCompletedControl | null
  /** The team's captain sees "Team activity" on the score panel (feature 122). */
  isCaptain: boolean
}

/** Layout v2 board (docs/design/mockups/board-a-desktop and board-b-mobile). */
export function BoardPage() {
  const { t } = useTranslation()
  const isDesktop = useIsDesktop()
  const events = useEvents('active')
  const event = events.data?.find((candidate) => candidate.status === 'active') ?? null
  const board = usePublicBoard(event?.id ?? null)
  const session = useSession()
  const ownScore = useOwnTeamScore(event?.id ?? null, Boolean(session.data))
  const score = ownScore.data ?? null
  const [search, setSearch] = useState('')
  const [tier, setTier] = useState<TierFilter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [hideCompleted, setHideCompleted] = useHideCompleted()
  const registration = useOwnRegistration(event?.id ?? '', event ? session.data?.id : undefined)
  // Events are listed on the home page now; the board only shows the active event (068).
  const playing =
    registration.data?.status === 'pending' || registration.data?.status === 'approved'
  const deciding = session.isLoading || (Boolean(session.data) && registration.isLoading)

  // Team activity (061) only exists for players on a team, like the score.
  const activity = useTeamActivity(event?.id ?? null, Boolean(score))
  // The player's own pre-verifications (062), as the submit button already reads them.
  const canSubmit = registration.data?.status === 'approved' && Boolean(registration.data.team_id)
  const submissions = useOwnSubmissions(canSubmit && event ? event.id : null)
  const preverifications = useMemo(
    () => (submissions.data ? preverificationStates(submissions.data.items) : null),
    [submissions.data],
  )
  const tiles = useMemo(
    () =>
      board.data
        ? boardToTiles(board.data, score, { activity: activity.data, preverifications })
        : [],
    [board.data, score, activity.data, preverifications],
  )
  const matches = useMemo(() => {
    if (!isFiltering(search, tier)) return null
    return new Map<string, TileMatch>(tiles.map((tile) => [tile.id, matchTile(tile, search, tier)]))
  }, [tiles, search, tier])
  const hiddenIds = useMemo(
    () =>
      new Set(
        score && hideCompleted
          ? tiles.filter((tile) => tile.progress?.complete).map((tile) => tile.id)
          : [],
      ),
    [tiles, score, hideCompleted],
  )
  const visibleTiles = useMemo(
    () => tiles.filter((tile) => !hiddenIds.has(tile.id)),
    [tiles, hiddenIds],
  )
  const matchCount = matches ? [...matches.values()].filter((match) => match.matches).length : null
  const summary = useFilterSummary(matchCount, tiles.length, search, tier)
  const state: BoardState = {
    tiles,
    score,
    shape: shapeOf(board.data),
    positions: board.data?.positions ?? [],
    rowBonus: board.data?.row_bonus ?? null,
    columnBonus: board.data?.column_bonus ?? null,
    matches,
    summary,
    search,
    setSearch,
    tier,
    setTier,
    // A completed tile that gets hidden closes its detail.
    selected: visibleTiles.find((tile) => tile.id === selectedId) ?? null,
    setSelectedId,
    visibleTiles,
    hiddenIds,
    hideCompleted: score
      ? { hide: hideCompleted, onChange: setHideCompleted, hiddenCount: hiddenIds.size }
      : null,
    isCaptain: registration.data?.status === 'approved' && registration.data.role === 'captain',
  }

  const boardView =
    event && !board.isLoading && !board.data ? (
      <p className="text-rs-muted">{t('board.unavailable')}</p>
    ) : event && board.data ? (
      isDesktop ? (
        <DesktopBoard event={event} state={state} />
      ) : (
        <MobileBoard event={event} state={state} />
      )
    ) : null

  return (
    <AppShell desktopPadding="md:px-8 md:pt-7">
      <div className="mx-auto flex max-w-[96rem] flex-col gap-3 md:gap-[18px]">
        {(events.isLoading || board.isLoading) && (
          <p role="status" className="text-rs-muted">
            {t('common.loading')}
          </p>
        )}
        {(events.isError || board.isError) && <p role="alert">{t('common.apiError')}</p>}
        {!events.isLoading && !event ? (
          <p className="m-0 rounded border border-rs-border bg-rs-surface p-6 text-center text-rs-muted">
            {t('board.noActiveEvent')}{' '}
            <Link to="/" className="font-semibold text-rs-gold-bright">
              {t('board.goHome')}
            </Link>
          </p>
        ) : (
          !deciding && (
            <>
              {event && !playing && (
                <InfoBanner>
                  {t('board.notPlaying')}{' '}
                  <Link to="/" className="font-semibold text-rs-gold-bright">
                    {t('board.goHome')}
                  </Link>
                </InfoBanner>
              )}
              {event && playing && <DropTrackerNotice />}
              {boardView}
            </>
          )
        )}
      </div>
    </AppShell>
  )
}

function teamActivityFor(state: BoardState, event: BingoEvent) {
  return state.isCaptain && state.score ? (
    <TeamActivityButton
      source={{ kind: 'own', eventId: event.id }}
      teamName={state.score.team_name}
    />
  ) : undefined
}

function workersFor(tile: Tile | null, event: BingoEvent) {
  return tile?.workers ? <TileWorkersSection tile={tile} eventId={event.id} /> : null
}

function DesktopBoard({ event, state }: { event: BingoEvent; state: BoardState }) {
  const { t } = useTranslation()
  const [view, setView] = useBoardView()
  const [helpOpen, setHelpOpen] = useState(false)
  const select = (tile: Tile) => state.setSelectedId(tile.id)
  const selectedMatch = state.selected ? state.matches?.get(state.selected.id) : undefined
  const reason = useProgressReason(event.id)

  return (
    <>
      <EventHeader
        event={event}
        action={<BoardSubmitButton eventId={event.id} positions={state.positions} />}
        hideTeam={Boolean(state.score)}
      />
      {state.score ? (
        <TeamScorePanel score={state.score} action={teamActivityFor(state, event)} />
      ) : (
        <InfoBanner>
          <strong>{t('board.progressNotice.title')}</strong> {t(reason)}
        </InfoBanner>
      )}
      <BoardToolbar
        search={state.search}
        onSearchChange={state.setSearch}
        tier={state.tier}
        onTierChange={state.setTier}
        view={view}
        onViewChange={setView}
        onHelp={() => setHelpOpen(true)}
        summary={state.summary}
        hideCompleted={state.hideCompleted}
      />
      <div className="flex items-start gap-6">
        {view === 'grid' ? (
          <BingoBoard
            tiles={state.tiles}
            shape={state.shape}
            matches={state.matches}
            selectedId={state.selected?.id ?? null}
            onSelect={select}
            completedRows={state.score?.completed_rows}
            completedColumns={state.score?.completed_columns}
            hiddenIds={state.hiddenIds}
          />
        ) : (
          <div className="min-w-0 flex-1">
            <TileList
              tiles={state.visibleTiles}
              matches={state.matches}
              selectedId={state.selected?.id ?? null}
              onSelect={select}
            />
          </div>
        )}
        <TileDetailPanel
          tile={state.selected}
          match={selectedMatch}
          unavailableReason={reason}
          onClose={() => state.setSelectedId(null)}
          extra={workersFor(state.selected, event)}
        />
      </div>
      {helpOpen && (
        <HelpDialog
          shape={state.shape}
          rowBonus={state.rowBonus}
          columnBonus={state.columnBonus}
          rulesText={event.rules_text ?? null}
          addenda={event.rules_addenda}
          tileUpdates={state.tiles.flatMap((tile) =>
            tile.lastUpdate ? [{ name: tile.name, ...tile.lastUpdate }] : [],
          )}
          onClose={() => setHelpOpen(false)}
        />
      )}
    </>
  )
}

function MobileBoard({ event, state }: { event: BingoEvent; state: BoardState }) {
  const { t } = useTranslation()
  const tierOptions = useTierOptions()
  const reason = useProgressReason(event.id)
  // Nothing is shown until a tile is tapped; tapping it again closes it (feature 025).
  const tile = state.selected
  // Previous/next skip hidden tiles (feature 118).
  const index = tile ? state.visibleTiles.indexOf(tile) : -1
  const step = (offset: number) => {
    const next = state.visibleTiles[index + offset]
    return next ? () => state.setSelectedId(next.id) : null
  }

  return (
    <>
      <MobileEventSummary
        event={event}
        hasScore={Boolean(state.score)}
        unavailableReason={reason}
      />
      {state.score && (
        <TeamScorePanel score={state.score} compact action={teamActivityFor(state, event)} />
      )}
      <BoardSubmitButton eventId={event.id} positions={state.positions} />
      <MobileSearch value={state.search} onChange={state.setSearch} />
      <SegmentedControl
        label={t('board.filter.label')}
        options={tierOptions}
        value={state.tier}
        onChange={state.setTier}
        variant="chip"
      />
      {state.hideCompleted && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <HideCompletedToggle control={state.hideCompleted} />
          <HiddenCompletedNote control={state.hideCompleted} />
        </div>
      )}
      <p role="status" className="sr-only">
        {state.summary ? `${state.summary.matched} ${state.summary.rest}` : ''}
      </p>
      <MiniMap
        tiles={state.tiles}
        shape={state.shape}
        matches={state.matches}
        summary={state.summary}
        currentId={tile?.id ?? null}
        hiddenIds={state.hiddenIds}
        onSelect={(selected) => state.setSelectedId(selected.id === tile?.id ? null : selected.id)}
      />
      {tile ? (
        <MobileTileDetail
          tile={tile}
          match={state.matches?.get(tile.id)}
          unavailableReason={reason}
          onPrevious={step(-1)}
          onNext={step(1)}
          onClose={() => state.setSelectedId(null)}
          extra={workersFor(tile, event)}
        />
      ) : (
        <p className="m-0 rounded border border-dashed border-rs-border px-3 py-4 text-center text-[13px] text-rs-muted">
          {t('board.miniMap.hint')}
        </p>
      )}
    </>
  )
}
