import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import type { BoardPosition } from '../../boards/types'
import { gatedPositions, preverificationStates, preverificationsToSend } from '../preverification'
import type { Submission } from '../types'
import { PreverificationCards } from './PreverificationCards'

interface PreverificationButtonProps {
  positions: BoardPosition[]
  submissions: Submission[]
  canSend: boolean
  className?: string
  /** Opens the submit form on that card. */
  onSend: (position: number) => void
}

/**
 * Beside "Submit with screenshot": every card that needs a pre-verification, what was already
 * sent for it and what happened to it. Hidden when the board has none.
 */
export function PreverificationButton({
  positions,
  submissions,
  canSend,
  className = '',
  onSend,
}: PreverificationButtonProps) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  if (!gatedPositions(positions).length) return null
  const toSend = preverificationsToSend(positions, preverificationStates(submissions))

  return (
    <>
      <Button className={className} onClick={() => setOpen(true)}>
        <VerifiedUserOutlinedIcon fontSize="small" aria-hidden="true" />
        {toSend
          ? t('preverification.button.toSend', { count: toSend })
          : t('preverification.button.label')}
      </Button>
      {open && (
        <FormModal
          title={t('preverification.button.label')}
          busy={false}
          onClose={() => setOpen(false)}
        >
          <PreverificationCards
            positions={positions}
            submissions={submissions}
            canSend={canSend}
            onSend={(position) => {
              setOpen(false)
              onSend(position)
            }}
          />
        </FormModal>
      )}
    </>
  )
}
