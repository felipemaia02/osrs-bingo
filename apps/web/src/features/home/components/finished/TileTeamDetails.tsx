import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../../components/ui/Button'
import { LoadingImage } from '../../../../components/ui/LoadingImage'
import type { Tile } from '../../../bingo/types'
import type { TileInfographic } from '../../../infographics/types'
import type { PodiumDrop, PodiumTeam } from '../../../scoring/types'
import { useResultImages } from './imageSource'
import { tileResult } from './results'

function DropRow({ drop }: { drop: PodiumDrop }) {
  const { t, i18n } = useTranslation()
  const number = new Intl.NumberFormat(i18n.language)
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-rs-border/40 py-2 last:border-b-0">
      <span className="min-w-0 break-words">
        <strong className="text-rs-gold-bright">
          {drop.manual
            ? t('podium.tile.manual', { progress: number.format(drop.progress) })
            : `${number.format(drop.quantity)}× ${drop.name}`}
        </strong>
      </span>
      {drop.player && <span className="text-[13px] text-rs-muted">{drop.player}</span>}
    </li>
  )
}

function TeamDrops({ team, position }: { team: PodiumTeam; position: number }) {
  const { t } = useTranslation()
  const drops = tileResult(team, position)?.drops ?? []
  return drops.length ? (
    <ul
      aria-label={t('podium.tile.drops', { team: team.team_name })}
      className="m-0 list-none rounded-[3px] border border-rs-border/60 bg-rs-inset px-3 py-1 text-sm"
    >
      {drops.map((drop, index) => (
        <DropRow key={index} drop={drop} />
      ))}
    </ul>
  ) : (
    <p className="m-0 rounded-[3px] border border-dashed border-rs-border px-3 py-5 text-center text-sm text-rs-muted">
      {t('podium.tile.empty', { team: team.team_name })}
    </p>
  )
}

/** One team on one tile: its infographic (126) with the drops on request, or the drops (125). */
export function TileTeamDetails({
  eventId,
  tile,
  team,
  infographic,
}: {
  eventId: string
  tile: Tile
  team: PodiumTeam
  infographic: TileInfographic | undefined
}) {
  const { t } = useTranslation()
  const { imageUrl } = useResultImages(eventId)
  const [showDrops, setShowDrops] = useState(false)
  const [failed, setFailed] = useState(false)
  if (!infographic || failed) return <TeamDrops team={team} position={tile.position} />
  const url = imageUrl(infographic)
  return (
    <div className="flex flex-col gap-3">
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        title={t('podium.fullSize')}
        className="block min-h-40 rounded-[3px] bg-rs-inset"
      >
        <LoadingImage
          src={url}
          alt={t('podium.tile.infographic', { tile: tile.name, team: team.team_name })}
          onFail={() => setFailed(true)}
          className="h-auto max-h-[80dvh] max-w-full object-contain"
        />
      </a>
      <Button
        className="self-center"
        aria-expanded={showDrops}
        onClick={() => setShowDrops(!showDrops)}
      >
        {t(showDrops ? 'podium.tile.hideDrops' : 'podium.tile.showDrops')}
      </Button>
      {showDrops && <TeamDrops team={team} position={tile.position} />}
    </div>
  )
}
