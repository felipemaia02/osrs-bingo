import { useEffect, useState } from 'react'
import ChevronLeftOutlinedIcon from '@mui/icons-material/ChevronLeftOutlined'
import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../../../components/ui/Badge'
import { Button } from '../../../../components/ui/Button'
import { CardImage } from '../../../../components/ui/CardImage'
import { FormModal } from '../../../../components/ui/FormModal'
import { SegmentedControl } from '../../../../components/ui/SegmentedControl'
import { TIER_TONE } from '../../../bingo/tierTone'
import type { Tile } from '../../../bingo/types'
import type { TileInfographic } from '../../../infographics/types'
import type { PodiumTeam } from '../../../scoring/types'
import { TeamIcon, TeamOption } from './TeamIcon'
import { TileTeamDetails } from './TileTeamDetails'
import { tileResult } from './results'

type Step = 1 | -1

const STEP_OF_KEY: Record<string, Step | undefined> = { ArrowLeft: -1, ArrowRight: 1 }

/** How each podium team did on one tile (feature 125). Arrow keys move between tiles. */
export function FinishedTileModal({
  eventId,
  tile,
  teams,
  infographics,
  onStep,
  onClose,
}: {
  eventId: string
  tile: Tile
  teams: PodiumTeam[]
  infographics: TileInfographic[]
  onStep: (step: Step) => void
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const number = new Intl.NumberFormat(i18n.language)
  // Kept while moving between tiles, to follow one team across the board.
  const [teamId, setTeamId] = useState(teams[0].team_id)
  const team = teams.find((candidate) => candidate.team_id === teamId) ?? teams[0]

  useEffect(() => {
    const move = (event: KeyboardEvent) => {
      const step = STEP_OF_KEY[event.key]
      if (step) onStep(step)
    }
    window.addEventListener('keydown', move)
    return () => window.removeEventListener('keydown', move)
  }, [onStep])

  const status = (candidate: PodiumTeam) => {
    const result = tileResult(candidate, tile.position)
    if (result?.complete) return t('podium.tile.done')
    return t(tile.perDrop ? 'podium.tile.pointsOf' : 'podium.tile.progressOf', {
      value: number.format(result?.progress ?? 0),
      total: number.format(result?.requirement ?? tile.requirement),
    })
  }

  return (
    <FormModal
      title={tile.name}
      busy={false}
      // Same width on every tile, so moving between them doesn't jump.
      size={infographics.length ? 'xl' : 'lg'}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <CardImage
            large
            name={tile.name}
            imageUrl={tile.imageUrl}
            className="h-20 w-24 shrink-0"
          />
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-sm">
            <Badge tone={TIER_TONE[tile.tier]}>{t(`tile.tier.${tile.tier}`)}</Badge>
            {tile.bonus && <Badge tone="gold">{t('board.bonus.badge')}</Badge>}
            <strong className="text-rs-gold-bright">
              {t(tile.perDrop ? 'board.upToPoints' : 'tile.points', { count: tile.points })}
            </strong>
          </div>
          <div className="flex shrink-0 gap-2">
            <Button size="icon" aria-label={t('podium.tile.previous')} onClick={() => onStep(-1)}>
              <ChevronLeftOutlinedIcon aria-hidden="true" />
            </Button>
            <Button size="icon" aria-label={t('podium.tile.next')} onClick={() => onStep(1)}>
              <ChevronRightOutlinedIcon aria-hidden="true" />
            </Button>
          </div>
        </div>
        <ul
          aria-label={t('podium.tile.results')}
          className="m-0 grid list-none gap-2 p-0 sm:grid-cols-3"
        >
          {teams.map((candidate) => (
            <li
              key={candidate.team_id}
              className="flex min-w-0 flex-col gap-0.5 rounded-[3px] border border-rs-border bg-rs-inset px-3 py-2 text-[13px]"
            >
              <span className="flex items-center gap-1.5">
                <TeamIcon
                  team={candidate}
                  done={tileResult(candidate, tile.position)?.complete ?? false}
                />
                <span className="min-w-0 break-words">{candidate.team_name}</span>
              </span>
              <strong
                className={
                  tileResult(candidate, tile.position)?.complete
                    ? 'text-rs-success-text'
                    : 'text-rs-muted'
                }
              >
                {status(candidate)}
              </strong>
            </li>
          ))}
        </ul>
        {teams.length > 1 && (
          <SegmentedControl<string>
            label={t('podium.tile.team')}
            variant="chip"
            value={team.team_id}
            onChange={setTeamId}
            options={teams.map((item) => ({
              value: item.team_id,
              label: <TeamOption teamName={item.team_name} />,
            }))}
          />
        )}
        <TileTeamDetails
          key={`${team.team_id}:${tile.position}`}
          eventId={eventId}
          tile={tile}
          team={team}
          infographic={infographics.find(
            (item) => item.team_id === team.team_id && item.position === tile.position,
          )}
        />
      </div>
    </FormModal>
  )
}
