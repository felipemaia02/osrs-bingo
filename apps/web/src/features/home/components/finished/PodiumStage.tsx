import { useState, type CSSProperties } from 'react'
import EmojiEventsIcon from '@mui/icons-material/EmojiEvents'
import MilitaryTechOutlinedIcon from '@mui/icons-material/MilitaryTechOutlined'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../../../components/ui/Badge'
import type { PodiumTeam } from '../../../scoring/types'
import { TeamLogo } from './TeamIcon'
import { useResultImages } from './imageSource'
import { useTeamLogo } from './teamLogos'

const CHAMPION = 1
/** Desktop columns of a full podium: 2nd, 1st, 3rd (DOM order stays 1st, 2nd, 3rd). */
const FULL_PODIUM = 3
const STAGE_ORDER = ['md:order-2', 'md:order-1', 'md:order-3']

function TeamChip({ team }: { team: PodiumTeam }) {
  return (
    <strong
      className={`flex min-h-9 w-full items-center justify-center gap-2 break-words rounded-[3px] px-2.5 py-1 text-rs-text ${
        team.team_color ? '' : 'bg-rs-raised'
      }`}
      style={team.team_color ? { backgroundColor: team.team_color } : undefined}
    >
      <TeamLogo teamName={team.team_name} className="size-6" />
      <span className="min-w-0">{team.team_name}</span>
    </strong>
  )
}

/** The captain's character on the team's block, with the team's logo behind it (133); nothing
 * without both. */
function Character({ eventId, team }: { eventId: string; team: PodiumTeam }) {
  const { t } = useTranslation()
  const { characterUrl } = useResultImages(eventId)
  const [failed, setFailed] = useState(false)
  const logo = useTeamLogo(team.team_name)
  const character =
    team.captain_id && team.character_version && !failed
      ? characterUrl(team.captain_id, team.character_version)
      : null
  if (!character && !logo) return null
  return (
    <span
      className={`relative flex h-[180px] w-full items-end justify-center ${
        team.position === CHAMPION ? 'md:h-[290px]' : 'md:h-[240px]'
      }`}
      style={{ '--glow': team.team_color ?? 'transparent' } as CSSProperties}
    >
      <TeamLogo
        teamName={team.team_name}
        className={`absolute inset-x-0 bottom-[4%] mx-auto h-[92%] max-w-full drop-shadow-[0_0_18px_var(--glow)] ${
          character ? 'opacity-55' : ''
        }`}
      />
      {character && (
        <img
          src={character}
          alt={t('podium.characterAlt', { captain: team.captain, team: team.team_name })}
          onError={() => setFailed(true)}
          className="relative h-full max-w-full object-contain object-bottom drop-shadow-[0_6px_10px_rgb(0_0_0/60%)]"
        />
      )}
    </span>
  )
}

function PodiumSpot({
  eventId,
  team,
  className,
}: {
  eventId: string
  team: PodiumTeam
  className: string
}) {
  const { t, i18n } = useTranslation()
  const number = new Intl.NumberFormat(i18n.language)
  const champion = team.position === CHAMPION
  return (
    <li className={`flex min-w-0 flex-col items-center ${className}`}>
      <Character key={team.character_version ?? 'none'} eventId={eventId} team={team} />
      <div
        className={`flex w-full flex-col items-center gap-2 rounded border p-3 text-center ${
          champion ? 'border-rs-gold bg-rs-raised md:pb-8 md:pt-5' : 'border-rs-border bg-rs-inset'
        }`}
      >
        <span
          className={`flex items-center gap-2 font-display font-bold text-rs-gold ${
            champion ? 'text-xl' : 'text-lg'
          }`}
        >
          {champion ? (
            <EmojiEventsIcon aria-hidden="true" />
          ) : (
            <MilitaryTechOutlinedIcon aria-hidden="true" />
          )}
          {champion
            ? t('podium.champion')
            : t('ranking.place', { count: team.position, ordinal: true })}
          {team.tied && <Badge tone="gold">{t('podium.tied')}</Badge>}
        </span>
        <TeamChip team={team} />
        <span className="flex items-baseline gap-1.5">
          <strong
            className={`font-display leading-none text-rs-gold-bright ${
              champion ? 'text-[40px]' : 'text-[32px]'
            }`}
          >
            {number.format(team.total)}
          </strong>
          <span className="text-sm text-rs-muted">{t('podium.points')}</span>
        </span>
        <span className="text-[13px] text-rs-muted">
          {t('podium.tiles', { count: team.completed_tiles })} ·{' '}
          {t('podium.bingos', { count: team.completed_lines })}
        </span>
        {team.members.length > 0 && (
          <span className="text-xs text-rs-muted">{team.members.join(', ')}</span>
        )}
      </div>
    </li>
  )
}

/** The podium teams, each with its captain's character (feature 125). Ties can add teams. */
export function PodiumStage({ eventId, teams }: { eventId: string; teams: PodiumTeam[] }) {
  const columns = { '--podium-teams': teams.length } as CSSProperties
  return (
    <ol
      className="m-0 grid list-none gap-4 p-0 md:grid-cols-[repeat(var(--podium-teams),minmax(0,1fr))] md:items-end md:gap-3.5"
      style={columns}
    >
      {teams.map((team, index) => (
        <PodiumSpot
          key={team.team_id}
          eventId={eventId}
          team={team}
          className={teams.length === FULL_PODIUM ? STAGE_ORDER[index] : ''}
        />
      ))}
    </ol>
  )
}
