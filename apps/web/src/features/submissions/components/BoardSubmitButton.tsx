import { useMemo, useState } from 'react'
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { useSession } from '../../auth/hooks/useSession'
import type { BoardPosition } from '../../boards/types'
import { useOwnRegistration } from '../../teams/hooks/useTeams'
import { useOwnSubmissions } from '../hooks/useSubmissions'
import { preverificationStates } from '../preverification'
import { PreverificationButton } from './PreverificationButton'
import { SubmitModal } from './SubmitModal'

interface BoardSubmitButtonProps {
  eventId: string
  positions: BoardPosition[]
}

/** Opens the submit modal straight from the board, for players who can submit (feature 044). */
export function BoardSubmitButton({ eventId, positions }: BoardSubmitButtonProps) {
  const { t } = useTranslation()
  const session = useSession()
  const registration = useOwnRegistration(eventId, session.data?.id)
  const own = registration.data
  const eligible = own?.status === 'approved' && Boolean(own.team_id)
  const submissions = useOwnSubmissions(eligible ? eventId : null)
  const gates = useMemo(
    () => preverificationStates(submissions.data?.items ?? []),
    [submissions.data],
  )
  // false = closed; null = open without a card; a number = open on that card.
  const [submitting, setSubmitting] = useState<number | null | false>(false)
  const [feedback, setFeedback] = useState<string | null>(null)

  if (!eligible) return null

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap gap-2 [&>*]:flex-1">
        <Button
          variant="primary"
          onClick={() => {
            setFeedback(null)
            setSubmitting(null)
          }}
        >
          <AddPhotoAlternateOutlinedIcon fontSize="small" aria-hidden="true" />
          {t('submissions.submit')}
        </Button>
        <PreverificationButton
          positions={positions}
          submissions={submissions.data?.items ?? []}
          canSend
          onSend={(position) => {
            setFeedback(null)
            setSubmitting(position)
          }}
        />
      </div>
      {feedback && (
        <p role="status" className="m-0 text-sm">
          {feedback}
        </p>
      )}
      {submitting !== false && (
        <SubmitModal
          eventId={eventId}
          positions={positions}
          preverification={gates}
          initialPosition={submitting ?? undefined}
          onSent={(key) => {
            setSubmitting(false)
            setFeedback(t(key))
          }}
          onClose={() => setSubmitting(false)}
        />
      )}
    </div>
  )
}
