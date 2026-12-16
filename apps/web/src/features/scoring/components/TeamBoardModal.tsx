import { shapeOf } from '../../boards/draft'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FormModal } from '../../../components/ui/FormModal'
import { SegmentedControl } from '../../../components/ui/SegmentedControl'
import { useIsDesktop } from '../../../hooks/useIsDesktop'
import { boardToTiles } from '../../bingo/boardTiles'
import { BingoBoard } from '../../bingo/components/BingoBoard'
import { MiniMap } from '../../bingo/components/MiniMap'
import { TeamActivityButton } from '../../bingo/components/TeamActivityButton'
import { TileDetailContent } from '../../bingo/components/TileDetailContent'
import { TileDetailPanel } from '../../bingo/components/TileDetailPanel'
import { TileWorkersSection } from '../../bingo/components/TileWorkersSection'
import { useAdminTeamActivity } from '../../bingo/hooks/useTileActivity'
import type { Tile } from '../../bingo/types'
import { useAdminBoard } from '../../boards/hooks/useBoards'
import { useTeamScore } from '../hooks/useScoring'
import type { PlayerContribution, RankingTeam } from '../types'
import { ManualProgressSection } from './ManualProgressSection'
import { TeamScorePanel } from './TeamScorePanel'

// Admins always get progress; this key only shows if a tile somehow has none.
const PROGRESS_UNAVAILABLE = 'board.progress.unavailable'

interface TeamBoardModalProps {
  eventId: string
  /** In ranking order; the switcher lists them all. */
  teams: RankingTeam[]
  /** Every ranked player: the selected team's can be credited with manual progress (114). */
  players: PlayerContribution[]
  /** Manual progress can be added or removed only while the event is active (114). */
  active: boolean
  initialTeamId: string
  onClose: () => void
}

/** A team's board with its progress, opened from the admin ranking (feature 058). */
export function TeamBoardModal({
  eventId,
  teams,
  players,
  active,
  initialTeamId,
  onClose,
}: TeamBoardModalProps) {
  const { t } = useTranslation()
  const isDesktop = useIsDesktop()
  const [teamId, setTeamId] = useState(initialTeamId)
  // Kept across team switches: the same square can be compared between teams.
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const board = useAdminBoard(eventId)
  const score = useTeamScore(eventId, teamId)
  const activity = useAdminTeamActivity(eventId, teamId)
  const team = teams.find((candidate) => candidate.team_id === teamId)
  const tiles = useMemo(
    () =>
      board.data && score.data
        ? boardToTiles(board.data, score.data, { activity: activity.data })
        : [],
    [board.data, score.data, activity.data],
  )
  const selected = tiles.find((tile) => tile.id === selectedId) ?? null
  const toggle = (tile: Tile) => setSelectedId(tile.id === selectedId ? null : tile.id)
  // Read-only: admins see who works on the tile but can't mark it (061).
  const workers = selected ? (
    <>
      {selected.workers && <TileWorkersSection tile={selected} eventId={null} />}
      <ManualProgressSection
        key={`${teamId}:${selected.position}`}
        eventId={eventId}
        teamId={teamId}
        position={selected.position}
        members={players.filter((player) => player.team_id === teamId)}
        canChange={active}
      />
    </>
  ) : null

  return (
    <FormModal
      title={t('ranking.board.title', { team: team?.team_name ?? '' })}
      size="xl"
      busy={false}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        {teams.length > 1 && (
          <SegmentedControl<string>
            label={t('ranking.team')}
            variant="chip"
            value={teamId}
            onChange={setTeamId}
            options={teams.map((item) => ({ value: item.team_id, label: item.team_name }))}
          />
        )}
        {board.isLoading || score.isLoading ? (
          <p role="status" className="m-0 text-rs-muted">
            {t('common.loading')}
          </p>
        ) : board.isError || score.isError || !board.data || !score.data ? (
          <p role="alert" className="m-0">
            {t('common.apiError')}
          </p>
        ) : (
          <>
            <TeamScorePanel
              score={score.data}
              compact
              action={
                <TeamActivityButton
                  source={{ kind: 'admin', eventId, teamId }}
                  teamName={score.data.team_name}
                />
              }
            />
            {isDesktop ? (
              <div className="flex items-start gap-4">
                <BingoBoard
                  tiles={tiles}
                  shape={shapeOf(board.data)}
                  matches={null}
                  selectedId={selectedId}
                  onSelect={toggle}
                />
                <TileDetailPanel
                  tile={selected}
                  unavailableReason={PROGRESS_UNAVAILABLE}
                  onClose={() => setSelectedId(null)}
                  extra={workers}
                />
              </div>
            ) : (
              <>
                <MiniMap
                  tiles={tiles}
                  shape={shapeOf(board.data)}
                  matches={null}
                  summary={null}
                  currentId={selectedId}
                  onSelect={toggle}
                />
                {selected && (
                  <section
                    aria-label={selected.name}
                    className="rounded border border-rs-border bg-rs-surface"
                  >
                    <h3 className="m-0 border-b border-rs-border px-3.5 py-3 font-display text-lg text-rs-gold-bright">
                      {selected.name}
                    </h3>
                    <TileDetailContent
                      tile={selected}
                      unavailableReason={PROGRESS_UNAVAILABLE}
                      extra={workers}
                    />
                  </section>
                )}
              </>
            )}
          </>
        )}
      </div>
    </FormModal>
  )
}
