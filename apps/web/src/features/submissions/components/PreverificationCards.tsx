import SendOutlinedIcon from '@mui/icons-material/SendOutlined'
import { useTranslation } from 'react-i18next'
import { Badge, type BadgeTone } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import { CardImage } from '../../../components/ui/CardImage'
import {
  PreverificationSteps,
  type PreverificationStep,
} from '../../bingo/components/PreverificationSteps'
import type { BoardPosition } from '../../boards/types'
import { cardImageUrl } from '../../cards/artwork'
import { gatedPositions, preverificationStepOf } from '../preverification'
import type { SubmissionStatus } from '../types'

/** Cards that still need the player's action come first. */
const ORDER: Record<PreverificationStep, number> = {
  rejected: 0,
  needed: 1,
  pending: 2,
  accepted: 3,
}

const TONE: Record<PreverificationStep, BadgeTone> = {
  rejected: 'danger',
  needed: 'info',
  pending: 'gold',
  accepted: 'success',
}

interface PreverificationCardsProps {
  positions: BoardPosition[]
  gates: Map<number, SubmissionStatus>
  canSend: boolean
  onSend: (position: number) => void
}

/**
 * Every card of the board that needs a pre-verification, with the player's state, what the
 * screenshot must show, the steps and a shortcut to send it.
 */
export function PreverificationCards({
  positions,
  gates,
  canSend,
  onSend,
}: PreverificationCardsProps) {
  const { t } = useTranslation()
  const cards = gatedPositions(positions)
    .map((item) => ({ item, step: preverificationStepOf(gates.get(item.position)) }))
    .sort((a, b) => ORDER[a.step] - ORDER[b.step] || a.item.position - b.item.position)

  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 rounded border border-rs-info bg-rs-info-bg px-3.5 py-2.5 text-[13px] text-rs-info-banner-text">
        {t('preverification.list.intro')}
      </p>
      {!cards.length && (
        <p className="m-0 rounded border border-rs-border bg-rs-surface p-8 text-center text-rs-muted">
          {t('preverification.list.empty')}
        </p>
      )}
      <ul
        className="m-0 flex list-none flex-col gap-3 p-0"
        aria-label={t('preverification.list.label')}
      >
        {cards.map(({ item, step }) => (
          <li
            key={item.position}
            aria-label={item.card.name}
            className="flex flex-col gap-2.5 rounded border border-rs-border bg-rs-surface p-3"
          >
            <div className="flex items-center gap-3">
              <CardImage
                name={item.card.name}
                imageUrl={cardImageUrl(item.card)}
                className="h-11 w-12 shrink-0"
              />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-semibold">{item.card.name}</span>
                <span className="text-xs text-rs-muted">
                  {item.bonus
                    ? `★ ${t('board.bonus.card')}`
                    : t('submissions.form.positionLabel', { row: item.row, column: item.column })}
                </span>
              </span>
              <Badge tone={TONE[step]}>{t(`preverification.list.state.${step}`)}</Badge>
            </div>
            <p className="m-0 whitespace-pre-line text-[13px]">
              <strong>{t('preverification.whatToShow')}</strong>{' '}
              {item.card.rule_note ?? t('preverification.list.noNote')}
            </p>
            <PreverificationSteps state={step} />
            {canSend && (step === 'needed' || step === 'rejected') && (
              <Button
                size="sm"
                variant="primary"
                className="self-start"
                onClick={() => onSend(item.position)}
              >
                <SendOutlinedIcon sx={{ fontSize: 16 }} aria-hidden="true" />
                {t(
                  step === 'rejected' ? 'preverification.list.resend' : 'preverification.list.send',
                )}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
