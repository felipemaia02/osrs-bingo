import { useDropLabel } from '../../cards/hooks/useDropLabel'
import type { ReactNode } from 'react'
import HourglassDisabledOutlinedIcon from '@mui/icons-material/HourglassDisabledOutlined'
import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined'
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined'
import { Trans, useTranslation } from 'react-i18next'
import { Badge } from '../../../components/ui/Badge'
import { TIER_TONE } from '../tierTone'
import type { Tile, TileMatch } from '../types'
import { CardImage } from '../../../components/ui/CardImage'
import { ManualDropBadge } from '../../cards/components/ManualDropBadge'
import { EstimateText } from '../../scoring/components/EstimateText'
import { PreverificationSteps } from './PreverificationSteps'
import { TileProgressLine } from './TileProgressLine'

interface TileDetailContentProps {
  tile: Tile
  match?: TileMatch
  /** The dialog already shows the name as its title. */
  /** i18n key: why team progress can't be shown (feature 025). */
  unavailableReason: string
  /** Shown under the team progress, e.g. who works on the tile (061). */
  extra?: ReactNode
}

/** Read-only tile rules (board-a-desktop detail panel). Drop weights are progress, never points. */
export function TileDetailContent({
  tile,
  match,
  unavailableReason,
  extra,
}: TileDetailContentProps) {
  const { t, i18n } = useTranslation()
  const dropLabel = useDropLabel()
  const highlighted = match?.matches ? match.matchedDrop?.name : undefined

  return (
    <>
      <CardImage
        name={tile.name}
        imageUrl={tile.imageUrl}
        className="h-[150px] w-full rounded-none"
        large
      />
      <div className="flex flex-col gap-3 p-3.5">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap gap-1.5">
            <Badge tone={TIER_TONE[tile.tier]}>{t(`tile.tier.${tile.tier}`)}</Badge>
            <Badge tone="neutral">{t('tile.points', { count: tile.points })}</Badge>
            {tile.bonus && <Badge tone="gold">★ {t('board.bonus.card')}</Badge>}
            {tile.requiresPreverification && (
              <Badge tone={tile.preverification === 'accepted' ? 'success' : 'info'}>
                {tile.preverification
                  ? t(`preverification.state.${tile.preverification}`)
                  : t('cards.preverification')}
              </Badge>
            )}
          </div>
        </div>
        {tile.lastUpdate && (
          <p
            role="note"
            className="m-0 rounded-[3px] border border-rs-border-strong bg-rs-warning-bg px-3 py-2 text-[13px]"
          >
            {t('board.panel.updated', {
              date: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(
                new Date(tile.lastUpdate.at),
              ),
              reason: tile.lastUpdate.reason,
            })}
          </p>
        )}
        {/* The card description takes the rule sentence's place when the card has one. */}
        <p className="m-0 whitespace-pre-line rounded-[3px] border border-rs-border/60 bg-rs-inset px-3 py-2.5 text-[13px]">
          {tile.description ?? (
            <Trans
              i18nKey={tile.perDrop ? 'board.panel.perDrop' : 'board.panel.completes'}
              values={{ requirement: tile.requirement, points: tile.points }}
              components={{ strong: <strong /> }}
            />
          )}
        </p>
        {tile.rules && (
          <section
            aria-label={t('board.panel.rules')}
            className="flex flex-col gap-1 rounded-[3px] border border-rs-border/60 bg-rs-inset px-3 py-2.5 text-[13px]"
          >
            <strong className="text-rs-gold-bright">{t('board.panel.rules')}</strong>
            <p className="m-0 whitespace-pre-line">{tile.rules}</p>
          </section>
        )}
        {tile.collectsBoardDrops && (
          <p className="m-0 text-[13px] text-rs-muted">{t('board.panel.collectsBoardDrops')}</p>
        )}
        {tile.estimate && tile.estimate.kills !== null && (
          <p className="m-0 text-[13px]" title={t('estimate.disclaimer')}>
            {t('estimate.fullTile')} <EstimateText estimate={tile.estimate} />
          </p>
        )}
        {tile.progress ? (
          <div className="flex flex-col gap-1.5 rounded-[3px] border border-rs-border/60 bg-rs-inset px-3 py-2.5">
            <strong className="text-[13px]">
              {t(tile.perDrop ? 'score.detailPerDrop' : 'score.detailProgress', {
                value: tile.progress.value,
                requirement: tile.progress.requirement,
                points: tile.points,
              })}
            </strong>
            <TileProgressLine progress={tile.progress} />
            {tile.progress.remaining && (
              <span className="text-xs">
                {t('estimate.remaining')} <EstimateText estimate={tile.progress.remaining} />
              </span>
            )}
            {tile.progress.drops.length > 0 && (
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0 text-xs">
                {tile.progress.drops.map((drop) => (
                  <li key={drop.name} className="flex justify-between gap-2">
                    <span>{t('score.dropCount', { name: drop.name, count: drop.count })}</span>
                    <span className="font-semibold text-rs-gold-bright">+{drop.progress}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <p className="m-0 flex items-center gap-2 text-[13px]">
            <HourglassDisabledOutlinedIcon
              fontSize="small"
              className="text-rs-muted"
              aria-hidden="true"
            />
            <span className="text-rs-muted">{t(unavailableReason)}</span>
          </p>
        )}
        {extra}
        <div>
          <div className="mb-1 flex items-baseline justify-between">
            <strong className="text-[13px]">
              {t('board.panel.drops', { count: tile.drops.length })}
            </strong>
            <span className="text-xs text-rs-muted">{t('board.panel.weightHint')}</span>
          </div>
          <ul className="m-0 list-none rounded-[3px] border border-rs-border/60 p-0">
            {tile.drops.map((drop) => {
              const matched = drop.name === highlighted
              return (
                <li
                  key={drop.key}
                  className={`border-b border-rs-border/45 px-2.5 py-[9px] last:border-b-0 ${
                    matched
                      ? 'bg-rs-raised shadow-[inset_3px_0_0_theme(colors.rs.gold-bright)]'
                      : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      {matched && (
                        <SearchOutlinedIcon
                          sx={{ fontSize: 16 }}
                          className="text-rs-gold-bright"
                          aria-hidden="true"
                        />
                      )}
                      {matched ? <strong>{dropLabel(drop)}</strong> : dropLabel(drop)}
                      {drop.manual_submission && <ManualDropBadge />}
                    </span>
                    <span className="flex items-baseline gap-2 whitespace-nowrap text-xs">
                      {drop.drop_rate && <span className="text-rs-muted">{drop.drop_rate}</span>}
                      <span className="font-semibold text-rs-gold-bright">
                        {t('cards.rules.progress', { count: drop.progress_weight })}
                      </span>
                    </span>
                  </div>
                  {drop.verification_note && (
                    <p className="m-0 mt-1 text-xs text-rs-muted">
                      {t('cards.rules.verification', { note: drop.verification_note })}
                    </p>
                  )}
                  {drop.only_from?.length ? (
                    <p className="m-0 mt-1 text-xs text-rs-muted">
                      {t('cards.rules.onlyFrom', { sources: drop.only_from.join(', ') })}
                    </p>
                  ) : null}
                  {drop.counting_restriction && (
                    <p className="m-0 mt-1 text-xs text-rs-muted">
                      {t('cards.rules.restriction', { note: drop.counting_restriction })}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
        {tile.requiresPreverification && (
          <section
            aria-label={t('cards.preverification')}
            className="flex flex-col gap-1.5 rounded-[3px] border border-rs-info bg-rs-info-bg px-3 py-2 text-xs text-rs-info-banner-text"
          >
            <strong>{t('preverification.panel.title')}</strong>
            {tile.ruleNote && (
              <span className="whitespace-pre-line">
                <strong>{t('preverification.whatToShow')}</strong> {tile.ruleNote}
              </span>
            )}
            {tile.preverification && <PreverificationSteps state={tile.preverification} />}
          </section>
        )}
        {tile.imageArtist && (
          <span className="text-xs text-rs-muted">
            {t('cards.artwork.credit', { artist: tile.imageArtist })}
          </span>
        )}
        {tile.imageSourceUrl && (
          <a
            href={tile.imageSourceUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-rs-gold-bright hover:text-rs-gold-hover"
          >
            {t('board.panel.imageSource', { name: tile.name })}
            <OpenInNewOutlinedIcon sx={{ fontSize: 14 }} aria-hidden="true" />
          </a>
        )}
      </div>
    </>
  )
}
