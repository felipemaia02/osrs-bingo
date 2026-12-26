import { useState } from 'react'
import EditOutlinedIcon from '@mui/icons-material/EditOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import type { RankingTeam } from '../../scoring/types'
import { useInfographics } from '../hooks/useInfographics'
import { GpCards } from './GpCards'
import { GpModal } from './GpModal'

/** The GP of each team as it will show, with the button to type it (127). */
export function GpAmounts({ eventId, teams }: { eventId: string; teams: RankingTeam[] }) {
  const { t } = useTranslation()
  const infographics = useInfographics(eventId)
  const [editing, setEditing] = useState(false)
  const [saved, setSaved] = useState(false)
  const amounts = infographics.data?.gp_made ?? []
  return (
    <div className="flex flex-col gap-3">
      {amounts.length > 0 && <GpCards teams={teams} amounts={amounts} />}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          disabled={!infographics.data || !teams.length}
          onClick={() => {
            setSaved(false)
            setEditing(true)
          }}
        >
          <EditOutlinedIcon fontSize="small" aria-hidden="true" />
          {t('endOfBingo.gpForm.title')}
        </Button>
        {saved && (
          <span role="status" className="text-sm text-rs-success-text">
            {t('endOfBingo.gpForm.saved')}
          </span>
        )}
      </div>
      {editing && (
        <GpModal
          eventId={eventId}
          teams={teams}
          amounts={amounts}
          onSaved={() => {
            setEditing(false)
            setSaved(true)
          }}
          onClose={() => setEditing(false)}
        />
      )}
    </div>
  )
}
