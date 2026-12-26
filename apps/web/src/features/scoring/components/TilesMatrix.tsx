import { useState } from 'react'
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined'
import ImageIcon from '@mui/icons-material/Image'
import UploadOutlinedIcon from '@mui/icons-material/UploadOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { useAdminBoard } from '../../boards/hooks/useBoards'
import { ImportModal } from '../../infographics/components/ImportModal'
import { TileInfographicModal } from '../../infographics/components/TileInfographicModal'
import { useInfographics } from '../../infographics/hooks/useInfographics'
import { useTeamScores } from '../hooks/useScoring'
import { progressShade, progressState } from '../progressShade'
import type { Ranking, TileProgressResponse } from '../types'
import { ProgressLegend } from './ProgressLegend'

const HEAD =
  'sticky top-0 z-10 border-b border-rs-border bg-rs-inset px-2 py-2 text-xs font-semibold'

/** Every tile by team: who completed what, and what nobody started (077 FR-006), and each
 * team's infographic on each tile (126). */
export function TilesMatrix({ ranking }: { ranking: Ranking }) {
  const { t } = useTranslation()
  const board = useAdminBoard(ranking.event_id)
  const teams = ranking.teams
  const scores = useTeamScores(
    ranking.event_id,
    teams.map((team) => team.team_id),
  )
  // Infographics are for active and finished events; the matrix doesn't depend on them.
  const infographics = useInfographics(ranking.event_status === 'draft' ? null : ranking.event_id)
  const images = infographics.data?.tiles
  const [importing, setImporting] = useState(false)
  const [editing, setEditing] = useState<{ teamId: string; position: number } | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  if (board.isLoading || scores.some((score) => score.isLoading))
    return (
      <p role="status" className="m-0 text-sm text-rs-muted">
        {t('common.loading')}
      </p>
    )
  if (!board.data || !board.data.positions.length || scores.some((score) => !score.data))
    return (
      <p className="m-0 rounded border border-dashed border-rs-border px-3.5 py-3 text-[13px] text-rs-muted">
        {t('dashboard.matrixEmpty')}
      </p>
    )
  const progress = teams.map(
    (_, index) =>
      new Map<number, TileProgressResponse>(
        scores[index].data!.tiles.map((tile) => [tile.position, tile]),
      ),
  )
  const positions = [...board.data.positions].sort((a, b) => a.position - b.position)
  const doneBy = (position: number) => progress.filter((map) => map.get(position)?.complete).length
  const untouched = positions.filter((slot) =>
    progress.every((map) => (map.get(slot.position)?.progress ?? 0) === 0),
  )
  const imageOf = (teamId: string, position: number) =>
    images?.find((image) => image.team_id === teamId && image.position === position)
  const placeName = (teamId: string, position: number) =>
    `${teams.find((team) => team.team_id === teamId)?.team_name} · ${position}. ${
      positions.find((slot) => slot.position === position)?.card.name
    }`
  return (
    <section
      aria-labelledby="ranking-matrix"
      className="flex flex-col gap-3 rounded border border-rs-border bg-rs-surface p-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="ranking-matrix" className="m-0 font-display text-lg text-rs-gold-bright">
            {t('dashboard.matrixTitle')}
          </h2>
          <span className="text-xs text-rs-muted">
            {t('dashboard.matrixHint')}
            {images && ` ${t('infographics.matrixHint')}`}
          </span>
        </div>
        {images && (
          <Button
            variant="primary"
            className="max-md:w-full"
            onClick={() => {
              setFeedback(null)
              setImporting(true)
            }}
          >
            <UploadOutlinedIcon fontSize="small" aria-hidden="true" />
            {t('infographics.import.title')}
          </Button>
        )}
      </div>
      {feedback && (
        <p role="status" className="m-0 text-sm text-rs-success-text">
          {feedback}
        </p>
      )}
      {untouched.length > 0 && (
        <p className="m-0 text-[13px]">
          <strong className="text-rs-gold">{t('dashboard.nobodyYet')}</strong>{' '}
          {untouched.map((slot) => slot.card.name).join(', ')}
        </p>
      )}
      {/* `relative` keeps the screen-reader texts inside the scroll area, not stretching the page. */}
      <div className="relative max-h-[480px] overflow-auto rounded-[3px] border border-rs-border/60">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr>
              <th className={`${HEAD} text-left`}>{t('dashboard.tile')}</th>
              {teams.map((team) => (
                <th key={team.team_id} className={`${HEAD} text-center`}>
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="size-2.5 rounded-full border border-rs-border-strong"
                      style={{ backgroundColor: team.team_color ?? undefined }}
                    />
                    {team.team_name}
                  </span>
                  {images && (
                    <span className="block font-normal text-rs-muted">
                      {t('infographics.count', {
                        done: images.filter((image) => image.team_id === team.team_id).length,
                        total: positions.length,
                      })}
                    </span>
                  )}
                </th>
              ))}
              <th className={`${HEAD} text-right`}>{t('dashboard.doneBy')}</th>
            </tr>
          </thead>
          <tbody>
            {positions.map((slot) => (
              <tr key={slot.position} className="border-b border-rs-border/30">
                <th scope="row" className="px-2 py-1.5 text-left font-normal">
                  {slot.card.name}
                  {slot.bonus && <span className="ml-1 text-rs-gold">★</span>}
                </th>
                {teams.map((team, index) => {
                  const tile = progress[index].get(slot.position)
                  const value = tile?.progress ?? 0
                  const requirement = tile?.requirement ?? 0
                  const complete = tile?.complete ?? false
                  const state = progressState(value, complete)
                  const label = t(`dashboard.cell.${state}`, {
                    team: team.team_name,
                    value,
                    requirement,
                  })
                  const hasImage = Boolean(imageOf(team.team_id, slot.position))
                  return (
                    <td
                      key={team.team_id}
                      className="whitespace-nowrap px-2 py-1.5 text-center align-middle"
                    >
                      <span
                        title={label}
                        className={`inline-flex h-6 min-w-12 align-middle items-center justify-center rounded-[3px] border px-1.5 text-[11px] tabular-nums ${progressShade(
                          value,
                          requirement,
                          complete,
                        )}`}
                      >
                        <span aria-hidden="true">
                          {state === 'complete'
                            ? '✓'
                            : state === 'partial'
                              ? `${value}/${requirement}`
                              : ''}
                        </span>
                        <span className="sr-only">{label}</span>
                      </span>
                      {images && (
                        <button
                          type="button"
                          aria-haspopup="dialog"
                          aria-label={t(hasImage ? 'infographics.editOf' : 'infographics.addOf', {
                            name: placeName(team.team_id, slot.position),
                          })}
                          title={t(hasImage ? 'infographics.edit' : 'infographics.add')}
                          onClick={() => {
                            setFeedback(null)
                            setEditing({ teamId: team.team_id, position: slot.position })
                          }}
                          className={`ml-1 inline-flex size-9 items-center justify-center rounded-[3px] align-middle hover:bg-rs-raised hover:text-rs-gold-bright md:size-7 ${
                            hasImage ? 'text-rs-gold' : 'text-rs-muted'
                          }`}
                        >
                          {hasImage ? (
                            <ImageIcon sx={{ fontSize: 18 }} aria-hidden="true" />
                          ) : (
                            <AddPhotoAlternateOutlinedIcon
                              sx={{ fontSize: 18 }}
                              aria-hidden="true"
                            />
                          )}
                        </button>
                      )}
                    </td>
                  )
                })}
                <td className="px-2 py-1.5 text-right tabular-nums text-rs-muted">
                  {doneBy(slot.position)}/{teams.length}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ProgressLegend />
      {importing && images && (
        <ImportModal
          eventId={ranking.event_id}
          teams={teams.map((team) => ({ id: team.team_id, name: team.team_name }))}
          tiles={new Map(positions.map((slot) => [slot.position, slot.card.name]))}
          current={images}
          onDone={(count) => {
            setImporting(false)
            setFeedback(t('infographics.import.done', { count }))
          }}
          onClose={() => setImporting(false)}
        />
      )}
      {editing && images && (
        <TileInfographicModal
          eventId={ranking.event_id}
          teamId={editing.teamId}
          position={editing.position}
          name={placeName(editing.teamId, editing.position)}
          infographic={imageOf(editing.teamId, editing.position)}
          onDone={(message) => {
            setEditing(null)
            setFeedback(message)
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  )
}
