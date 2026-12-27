import { useState } from 'react'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import type { PlayerContribution, RankingTeam } from '../../scoring/types'
import { useInfographics } from '../hooks/useInfographics'
import { adminInfographicUrl } from '../imageUrls'
import { GpCards } from './GpCards'
import { GpModal } from './GpModal'
import { PlayerGpModal } from './PlayerGpModal'
import { TeamLogos } from './TeamLogos'

/** The GP of each team as it will show, with the buttons to type it and each player's (127, 130). */
export function GpAmounts({
  eventId,
  teams,
  players,
}: {
  eventId: string
  teams: RankingTeam[]
  players: PlayerContribution[]
}) {
  const { t } = useTranslation()
  const infographics = useInfographics(eventId)
  const [editing, setEditing] = useState<'teams' | 'players' | null>(null)
  const [saved, setSaved] = useState(false)
  const amounts = infographics.data?.gp_made ?? []
  const playerAmounts = infographics.data?.gp_players ?? []
  const withoutIcon = new Set(
    playerAmounts.flatMap((player) =>
      player.items.filter((item) => !item.icon_url).map((item) => item.name),
    ),
  )
  const logos = infographics.data?.logos ?? []
  const logoUrl = (teamId: string) => {
    const logo = logos.find((item) => item.team_id === teamId)
    return logo && adminInfographicUrl(eventId, logo)
  }
  const open = (form: 'teams' | 'players') => () => {
    setSaved(false)
    setEditing(form)
  }
  const done = () => {
    setEditing(null)
    setSaved(true)
  }
  return (
    <div className="flex flex-col gap-3">
      {amounts.length > 0 && <GpCards teams={teams} amounts={amounts} logoUrl={logoUrl} />}
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={!infographics.data || !teams.length} onClick={open('teams')}>
          <EditOutlinedIcon fontSize="small" aria-hidden="true" />
          {t('endOfBingo.gpForm.title')}
        </Button>
        <Button disabled={!infographics.data} onClick={open('players')}>
          <EditOutlinedIcon fontSize="small" aria-hidden="true" />
          {t('endOfBingo.playerGp.title')}
        </Button>
        {playerAmounts.length > 0 && (
          <span className="text-[13px] text-rs-muted">
            {t('podium.contributors.count', { count: playerAmounts.length })}
          </span>
        )}
        {saved && (
          <span role="status" className="text-sm text-rs-success-text">
            {t('endOfBingo.gpForm.saved')}
          </span>
        )}
      </div>
      {withoutIcon.size > 0 && (
        <p className="m-0 text-[13px] text-rs-muted [overflow-wrap:anywhere]">
          {t('endOfBingo.playerGp.noPicture', { names: [...withoutIcon].join(', ') })}
        </p>
      )}
      {infographics.data && teams.length > 0 && (
        <TeamLogos eventId={eventId} teams={teams} logos={logos} />
      )}
      {editing === 'teams' && (
        <GpModal
          eventId={eventId}
          teams={teams}
          amounts={amounts}
          onSaved={done}
          onClose={() => setEditing(null)}
        />
      )}
      {editing === 'players' && (
        <PlayerGpModal
          eventId={eventId}
          players={players}
          current={playerAmounts}
          onSaved={done}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}
