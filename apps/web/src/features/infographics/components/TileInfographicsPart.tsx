import { useState } from 'react'
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined'
import ImageIcon from '@mui/icons-material/Image'
import UploadOutlinedIcon from '@mui/icons-material/UploadOutlined'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { useAdminBoard } from '../../boards/hooks/useBoards'
import type { RankingTeam } from '../../scoring/types'
import { useInfographicMutations, useInfographics } from '../hooks/useInfographics'
import { ImageModal } from './ImageModal'
import { ImportModal } from './ImportModal'
import { PagePart } from './PagePart'

const HEAD =
  'sticky top-0 z-10 border-b border-rs-border bg-rs-inset px-2 py-2 text-xs font-semibold'

/** Each team's infographic on each tile: many at once, or one from its cell (126, 127). */
export function TileInfographicsPart({
  eventId,
  teams,
}: {
  eventId: string
  teams: RankingTeam[]
}) {
  const { t } = useTranslation()
  const board = useAdminBoard(eventId)
  const infographics = useInfographics(eventId)
  const { saveTile } = useInfographicMutations(eventId)
  const [importing, setImporting] = useState(false)
  const [editing, setEditing] = useState<{ teamId: string; position: number } | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const images = infographics.data?.tiles ?? []
  const positions = [...(board.data?.positions ?? [])].sort((a, b) => a.position - b.position)
  const ready = Boolean(infographics.data) && positions.length > 0 && teams.length > 0
  const imageOf = (teamId: string, position: number) =>
    images.find((image) => image.team_id === teamId && image.position === position)
  const placeName = (teamId: string, position: number) =>
    `${teams.find((team) => team.team_id === teamId)?.team_name} · ${position}. ${
      positions.find((slot) => slot.position === position)?.card.name
    }`
  return (
    <PagePart
      title={t('endOfBingo.tiles.title')}
      description={t('endOfBingo.tiles.description')}
      state={
        ready && (
          <Badge tone={images.length ? 'success' : 'neutral'}>
            {t('infographics.count', {
              done: images.length,
              total: positions.length * teams.length,
            })}
          </Badge>
        )
      }
      action={
        <Button
          variant="primary"
          className="max-md:w-full"
          disabled={!ready}
          onClick={() => {
            setFeedback(null)
            setImporting(true)
          }}
        >
          <UploadOutlinedIcon fontSize="small" aria-hidden="true" />
          {t('infographics.import.title')}
        </Button>
      }
    >
      {feedback && (
        <p role="status" className="m-0 text-sm text-rs-success-text">
          {feedback}
        </p>
      )}
      {board.isError || infographics.isError ? (
        <p role="alert" className="m-0 text-sm text-rs-danger-text">
          {t('common.apiError')}
        </p>
      ) : board.isLoading || infographics.isLoading ? (
        <p role="status" className="m-0 text-sm text-rs-muted">
          {t('common.loading')}
        </p>
      ) : !ready ? (
        <p className="m-0 text-sm text-rs-muted">{t('endOfBingo.tiles.missing')}</p>
      ) : (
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
                        className="size-2.5 shrink-0 rounded-full border border-rs-border-strong"
                        style={{ backgroundColor: team.team_color ?? undefined }}
                      />
                      {team.team_name}
                    </span>
                    <span className="block font-normal text-rs-muted">
                      {t('infographics.count', {
                        done: images.filter((image) => image.team_id === team.team_id).length,
                        total: positions.length,
                      })}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {positions.map((slot) => (
                <tr key={slot.position} className="border-b border-rs-border/30">
                  <th scope="row" className="px-2 py-1 text-left font-normal">
                    <span className="text-rs-muted">{slot.position}.</span> {slot.card.name}
                    {slot.bonus && <span className="ml-1 text-rs-gold">★</span>}
                  </th>
                  {teams.map((team) => {
                    const hasImage = Boolean(imageOf(team.team_id, slot.position))
                    const Icon = hasImage ? ImageIcon : AddPhotoAlternateOutlinedIcon
                    return (
                      <td key={team.team_id} className="px-2 py-1 text-center align-middle">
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
                          className={`inline-flex size-9 items-center justify-center rounded-[3px] align-middle hover:bg-rs-raised hover:text-rs-gold-bright md:size-8 ${
                            hasImage ? 'text-rs-gold' : 'text-rs-muted'
                          }`}
                        >
                          <Icon sx={{ fontSize: 20 }} aria-hidden="true" />
                        </button>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {importing && (
        <ImportModal
          eventId={eventId}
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
      {editing && (
        <ImageModal
          eventId={eventId}
          name={placeName(editing.teamId, editing.position)}
          image={imageOf(editing.teamId, editing.position)}
          send={(image) => saveTile.mutateAsync({ eventId, ...editing, image })}
          onDone={(message) => {
            setEditing(null)
            setFeedback(message)
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </PagePart>
  )
}
