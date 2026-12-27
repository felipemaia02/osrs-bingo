import { useId, useState, type ReactNode } from 'react'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import type { PlayerContribution, RankingTeam } from '../../scoring/types'
import { formatGp } from '../gp'
import { useInfographics } from '../hooks/useInfographics'
import { adminInfographicUrl } from '../imageUrls'
import { GpModal } from './GpModal'
import { PlayerGpModal } from './PlayerGpModal'

const TOP_PLAYERS = 3
const ROW =
  'flex min-h-11 min-w-0 items-center gap-2.5 border-b border-rs-border/45 py-1.5 text-sm last:border-b-0'

type Form = 'teams' | 'players'

/** One of the two lists, with what it has now and the button to change it. */
function Block({
  title,
  saved,
  disabled,
  onEdit,
  children,
}: {
  title: string
  saved: boolean
  disabled: boolean
  onEdit: () => void
  children: ReactNode
}) {
  const { t } = useTranslation()
  const titleId = useId()
  return (
    <div
      role="group"
      aria-labelledby={titleId}
      className="flex min-w-0 flex-col gap-1.5 rounded-[3px] border border-rs-border bg-rs-inset p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id={titleId} className="m-0 text-[15px] font-semibold">
          {title}
        </h3>
        <Button
          disabled={disabled}
          aria-label={t('endOfBingo.gpForm.edit', { list: title })}
          onClick={onEdit}
        >
          <EditOutlinedIcon fontSize="small" aria-hidden="true" />
          {t('common.edit')}
        </Button>
      </div>
      {saved && (
        <span role="status" className="text-sm text-rs-success-text">
          {t('endOfBingo.gpForm.saved')}
        </span>
      )}
      {children}
    </div>
  )
}

function Amount({ value }: { value: number }) {
  const { i18n } = useTranslation()
  return (
    <span className="ml-auto whitespace-nowrap font-display text-lg text-rs-gold-bright">
      {formatGp(value, i18n.language)}
    </span>
  )
}

/** What each team and each player made, as filled in so far (127, 130, 134). */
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
  const [editing, setEditing] = useState<Form | null>(null)
  const [saved, setSaved] = useState<Form | null>(null)
  const amounts = infographics.data?.gp_made ?? []
  const playerAmounts = infographics.data?.gp_players ?? []
  const withoutIcon = new Set(
    playerAmounts.flatMap((player) =>
      player.items.filter((item) => !item.icon_url).map((item) => item.name),
    ),
  )
  const rows = teams
    .map((team) => ({
      team,
      amount: amounts.find((row) => row.team_id === team.team_id)?.amount ?? null,
      logo: infographics.data?.logos.find((logo) => logo.team_id === team.team_id),
    }))
    .sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1))
  const open = (form: Form) => () => {
    setSaved(null)
    setEditing(form)
  }
  const done = () => {
    setSaved(editing)
    setEditing(null)
  }
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <Block
        title={t('endOfBingo.gpForm.title')}
        saved={saved === 'teams'}
        disabled={!infographics.data || !teams.length}
        onEdit={open('teams')}
      >
        <ul className="m-0 list-none p-0">
          {rows.map(({ team, amount, logo }) => (
            <li key={team.team_id} className={ROW}>
              {logo ? (
                <img
                  src={adminInfographicUrl(eventId, logo)}
                  alt=""
                  className="size-7 shrink-0 object-contain"
                />
              ) : (
                <span className="flex size-7 shrink-0 items-center justify-center">
                  <span
                    aria-hidden="true"
                    className="size-3 rounded-full border border-rs-border-strong"
                    style={{ backgroundColor: team.team_color ?? undefined }}
                  />
                </span>
              )}
              <span className="min-w-0 break-words">{team.team_name}</span>
              {amount === null ? (
                <span className="ml-auto whitespace-nowrap text-[13px] text-rs-muted">
                  {t('endOfBingo.gpForm.missing')}
                </span>
              ) : (
                <Amount value={amount} />
              )}
            </li>
          ))}
        </ul>
      </Block>
      <Block
        title={t('endOfBingo.playerGp.title')}
        saved={saved === 'players'}
        disabled={!infographics.data}
        onEdit={open('players')}
      >
        {playerAmounts.length > 0 ? (
          <>
            <ol className="m-0 list-none p-0">
              {playerAmounts.slice(0, TOP_PLAYERS).map((player, index) => (
                <li key={player.name} className={ROW}>
                  <span className="w-7 shrink-0 text-center font-display text-lg text-rs-gold-bright">
                    {index + 1}
                  </span>
                  <span className="min-w-0 [overflow-wrap:anywhere]">{player.name}</span>
                  <Amount value={player.amount} />
                </li>
              ))}
            </ol>
            <span className="text-[13px] text-rs-muted">
              {t('endOfBingo.playerGp.inList', { count: playerAmounts.length })}
            </span>
          </>
        ) : (
          <span className="py-2 text-[13px] text-rs-muted">{t('endOfBingo.playerGp.none')}</span>
        )}
        {withoutIcon.size > 0 && (
          <p className="m-0 text-[13px] text-rs-muted [overflow-wrap:anywhere]">
            {t('endOfBingo.playerGp.noPicture', { names: [...withoutIcon].join(', ') })}
          </p>
        )}
      </Block>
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
