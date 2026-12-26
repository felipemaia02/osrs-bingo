import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined'
import EmojiEventsOutlinedIcon from '@mui/icons-material/EmojiEventsOutlined'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import GridViewOutlinedIcon from '@mui/icons-material/GridViewOutlined'
import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import PersonAddAlt1OutlinedIcon from '@mui/icons-material/PersonAddAlt1Outlined'
import PersonAddDisabledOutlinedIcon from '@mui/icons-material/PersonAddDisabledOutlined'
import RuleOutlinedIcon from '@mui/icons-material/RuleOutlined'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Button } from '../../../components/ui/Button'
import { useEventReadiness } from '../hooks/useEvents'
import type { BingoEvent } from '../types'

export type EventTransition = 'activate' | 'finish'

interface EventActionsProps {
  event: BingoEvent
  mobile: boolean
  onEdit: (event: BingoEvent) => void
  onRules: (event: BingoEvent) => void
  onTransition: (event: BingoEvent, action: EventTransition) => void
  /** Registrations open/closed (feature 085); omitted where the page doesn't offer it. */
  onRegistration?: (event: BingoEvent) => void
}

const ICON = { fontSize: 18 }

/** Actions allowed by the event status (feature 002): drafts edit/board/activate, active finishes. */
export function EventActions({
  event,
  mobile,
  onEdit,
  onRules,
  onTransition,
  onRegistration,
}: EventActionsProps) {
  const { t } = useTranslation()
  const size = mobile ? 'md' : 'sm'
  const grow = mobile ? 'flex-1' : ''
  const named = (label: string) => t(label) + ' · ' + event.name
  const readiness = useEventReadiness(event.status === 'draft' ? event.id : null)
  const missing = (readiness.data?.items ?? []).filter((item) => item.required && !item.done)
  const blocked = missing.length > 0

  const linkSize = mobile ? 'min-h-11 px-3.5 text-sm' : 'min-h-[34px] px-2.5 text-[13px]'
  const link = (to: string, label: string, Icon: typeof GridViewOutlinedIcon) => (
    <Link
      to={to}
      aria-label={named(label)}
      className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-[3px] border border-rs-border bg-rs-surface text-rs-text hover:border-rs-border-strong ${linkSize} ${grow}`}
    >
      <Icon sx={ICON} aria-hidden="true" />
      {t(label)}
    </Link>
  )
  // The end of bingo page can be prepared before the event finishes (feature 127).
  const endOfBingo = link(
    `/admin/events/${event.id}/end-of-bingo`,
    'events.actions.endOfBingo',
    EmojiEventsOutlinedIcon,
  )

  if (event.status === 'finished')
    return (
      <div className={`flex flex-wrap items-center gap-3 ${mobile ? '' : 'justify-end'}`}>
        <span className="inline-flex items-center gap-1.5 text-xs text-rs-muted">
          <LockOutlinedIcon sx={{ fontSize: 16 }} aria-hidden="true" />
          {t('events.readOnly')}
        </span>
        {endOfBingo}
      </div>
    )
  const registrationLabel = event.registration_open
    ? 'events.actions.registrationOpen'
    : 'events.actions.registrationClosed'
  const registration = onRegistration && (
    <Button
      size={size}
      className={grow}
      aria-pressed={Boolean(event.registration_open)}
      aria-label={named(registrationLabel)}
      onClick={() => onRegistration(event)}
    >
      {event.registration_open ? (
        <PersonAddAlt1OutlinedIcon sx={ICON} aria-hidden="true" />
      ) : (
        <PersonAddDisabledOutlinedIcon sx={ICON} aria-hidden="true" />
      )}
      {t(registrationLabel)}
    </Button>
  )
  if (event.status === 'active')
    return (
      <div className={`flex flex-wrap items-center gap-2 ${mobile ? '' : 'justify-end'}`}>
        {registration}
        {endOfBingo}
        <Button
          size={size}
          className={grow}
          aria-label={named('events.actions.rules')}
          onClick={() => onRules(event)}
        >
          <RuleOutlinedIcon sx={ICON} aria-hidden="true" />
          {t('events.actions.rules')}
        </Button>
        <Button
          variant="danger"
          size={size}
          className={grow}
          aria-label={named('events.actions.finish')}
          onClick={() => onTransition(event, 'finish')}
        >
          <CheckCircleOutlinedIcon sx={ICON} aria-hidden="true" />
          {t('events.actions.finish')}
        </Button>
      </div>
    )
  return (
    <div className={`flex flex-wrap items-center gap-2 ${mobile ? '' : 'justify-end'}`}>
      {registration}
      <Button
        size={size}
        className={grow}
        aria-label={named('events.actions.edit')}
        onClick={() => onEdit(event)}
      >
        <EditOutlinedIcon sx={ICON} aria-hidden="true" />
        {t('events.actions.edit')}
      </Button>
      {link(
        `/admin/boards?event=${encodeURIComponent(event.id)}`,
        'events.actions.board',
        GridViewOutlinedIcon,
      )}
      <Button
        size={size}
        className={grow}
        aria-label={named('events.actions.rules')}
        onClick={() => onRules(event)}
      >
        <RuleOutlinedIcon sx={ICON} aria-hidden="true" />
        {t('events.actions.rules')}
      </Button>
      <Button
        variant="primary"
        size={size}
        className={grow}
        aria-label={named('events.actions.activate')}
        aria-describedby={blocked ? `activate-blocked-${event.id}` : undefined}
        disabled={blocked}
        onClick={() => onTransition(event, 'activate')}
      >
        <PlayArrowIcon sx={ICON} aria-hidden="true" />
        {t('events.actions.activateShort')}
      </Button>
      {blocked && (
        <span
          id={`activate-blocked-${event.id}`}
          className="basis-full text-xs text-rs-danger-text"
        >
          {t('events.readiness.blocked', {
            items: missing.map((item) => t(`events.readiness.items.${item.key}`)).join(', '),
          })}
        </span>
      )}
    </div>
  )
}
