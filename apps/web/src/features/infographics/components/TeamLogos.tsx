import { useState } from 'react'
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined'
import { useTranslation } from 'react-i18next'
import type { RankingTeam } from '../../scoring/types'
import { useInfographicMutations } from '../hooks/useInfographics'
import { adminInfographicUrl } from '../imageUrls'
import type { TeamLogo } from '../types'
import { ImageModal } from './ImageModal'

/** One place per team to send, see, replace or remove its logo (132). */
export function TeamLogos({
  eventId,
  teams,
  logos,
}: {
  eventId: string
  teams: RankingTeam[]
  logos: TeamLogo[]
}) {
  const { t } = useTranslation()
  const { saveLogo } = useInfographicMutations(eventId)
  const [editing, setEditing] = useState<RankingTeam | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const logoOf = (team: RankingTeam) => logos.find((logo) => logo.team_id === team.team_id)
  const nameOf = (team: RankingTeam) => t('endOfBingo.logos.of', { team: team.team_name })
  return (
    <div className="flex flex-col gap-2">
      <strong className="text-sm">{t('endOfBingo.logos.title')}</strong>
      {feedback && (
        <p role="status" className="m-0 text-sm text-rs-success-text">
          {feedback}
        </p>
      )}
      <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(100%,220px),1fr))] gap-2 p-0">
        {teams.map((team) => {
          const logo = logoOf(team)
          return (
            <li key={team.team_id} className="min-w-0">
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={t(logo ? 'infographics.editOf' : 'infographics.addOf', {
                  name: nameOf(team),
                })}
                onClick={() => {
                  setFeedback(null)
                  setEditing(team)
                }}
                className="flex min-h-14 w-full items-center gap-2.5 rounded-[3px] border border-dashed border-rs-border bg-rs-inset p-2 text-left text-[13px] text-rs-text hover:border-rs-gold-bright"
              >
                {logo ? (
                  <img
                    src={adminInfographicUrl(eventId, logo)}
                    alt=""
                    className="size-10 shrink-0 object-contain"
                  />
                ) : (
                  <span className="flex size-10 shrink-0 items-center justify-center">
                    <AddPhotoAlternateOutlinedIcon className="text-rs-gold" aria-hidden="true" />
                  </span>
                )}
                <span className="min-w-0 break-words">{team.team_name}</span>
              </button>
            </li>
          )
        })}
      </ul>
      {editing && (
        <ImageModal
          eventId={eventId}
          name={nameOf(editing)}
          image={logoOf(editing)}
          send={(image) => saveLogo.mutateAsync({ eventId, teamId: editing.team_id, image })}
          onDone={(message) => {
            setEditing(null)
            setFeedback(message)
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}
