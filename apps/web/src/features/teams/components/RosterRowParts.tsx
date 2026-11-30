import CheckOutlinedIcon from '@mui/icons-material/CheckOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import ScheduleOutlinedIcon from '@mui/icons-material/ScheduleOutlined'
import PersonRemoveOutlinedIcon from '@mui/icons-material/PersonRemoveOutlined'
import RateReviewOutlinedIcon from '@mui/icons-material/RateReviewOutlined'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../../components/ui/Badge'
import { Button } from '../../../components/ui/Button'
import type { Player } from '../types'

export interface RowHandlers {
  onApprove: (player: Player) => void
  onApproveAsReviewer: (player: Player) => void
  onRemove: (player: Player) => void
  onEdit: (player: Player) => void
}

export function RoleBadge({ player }: { player: Player }) {
  const { t } = useTranslation()
  if (!player.role) return <span className="text-rs-muted">—</span>
  return (
    <Badge tone={player.role === 'captain' ? 'gold' : 'info'}>
      {t(`teams.roles.${player.role}`)}
    </Badge>
  )
}

export function BuyInBadge({ player }: { player: Player }) {
  const { t } = useTranslation()
  if (!player.buy_in_status) return <span className="text-rs-muted">—</span>
  if (player.buy_in_status === 'pending')
    return (
      <Badge tone="gold">
        <ScheduleOutlinedIcon sx={{ fontSize: 13 }} aria-hidden="true" />
        {t('teams.buyIn.pending')}
      </Badge>
    )
  return (
    <span className="inline-flex flex-col items-start gap-0.5">
      <Badge tone="success">
        <CheckOutlinedIcon sx={{ fontSize: 13 }} aria-hidden="true" />
        {t('teams.buyIn.paid')}
      </Badge>
      {player.buy_in_admin_name && (
        <span className="text-xs text-rs-muted">
          {t('teams.buyIn.to', { name: player.buy_in_admin_name })}
        </span>
      )}
    </span>
  )
}

export function StatusBadge({ player }: { player: Player }) {
  const { t } = useTranslation()
  return player.status === 'pending' ? (
    <Badge tone="gold">{t('teams.status.pending')}</Badge>
  ) : (
    <Badge tone="success">{t('teams.status.approved')}</Badge>
  )
}

/** Approve, edit role/buy-in and remove a pending request. */
export function RowActions({
  player,
  busy,
  mobile,
  handlers,
}: {
  player: Player
  busy: boolean
  mobile: boolean
  handlers: RowHandlers
}) {
  const { t } = useTranslation()
  const size = mobile ? 'md' : 'sm'
  return (
    <span className={`inline-flex gap-1.5 ${mobile ? 'w-full gap-2' : ''}`}>
      <Button
        size={size}
        className={mobile ? 'flex-1' : ''}
        disabled={busy}
        aria-label={t('teams.approvePlayer', { name: player.display_name })}
        onClick={() => handlers.onApprove(player)}
      >
        {mobile && <CheckOutlinedIcon fontSize="small" aria-hidden="true" />}
        {t('teams.approve')}
      </Button>
      <Button
        size={mobile ? 'icon' : 'sm'}
        disabled={busy}
        aria-label={t('teams.approveReviewerPlayer', { name: player.display_name })}
        title={t('teams.approveReviewerPlayer', { name: player.display_name })}
        onClick={() => handlers.onApproveAsReviewer(player)}
      >
        <RateReviewOutlinedIcon sx={{ fontSize: 18 }} aria-hidden="true" />
      </Button>
      <Button
        size={mobile ? 'icon' : 'sm'}
        disabled={busy}
        aria-label={t('teams.participant.edit', { name: player.display_name })}
        title={t('teams.participant.edit', { name: player.display_name })}
        onClick={() => handlers.onEdit(player)}
      >
        <EditOutlinedIcon sx={{ fontSize: 18 }} aria-hidden="true" />
      </Button>
      <Button
        size={mobile ? 'icon' : 'sm'}
        disabled={busy}
        aria-label={t('teams.removePlayer', { name: player.display_name })}
        title={t('teams.removePlayer', { name: player.display_name })}
        onClick={() => handlers.onRemove(player)}
      >
        <PersonRemoveOutlinedIcon sx={{ fontSize: 18 }} aria-hidden="true" />
      </Button>
    </span>
  )
}

/** Requested while the event was active (feature 037). */
export function LateJoinBadge({ player }: { player: Player }) {
  const { t } = useTranslation()
  if (!player.joined_late) return null
  return <Badge tone="info">{t('teams.lateJoin')}</Badge>
}
