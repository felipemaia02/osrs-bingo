import { useState } from 'react'
import GroupOutlinedIcon from '@mui/icons-material/GroupOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import type { ActivitySummarySource } from '../types'
import { TeamActivityModal } from './TeamActivityModal'

/** Opens the team table (feature 122); shown only to the team's captain and to admins. */
export function TeamActivityButton({
  source,
  teamName,
}: {
  source: ActivitySummarySource
  teamName: string
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <GroupOutlinedIcon fontSize="small" aria-hidden="true" />
        {t('activity.team.button')}
      </Button>
      {open && (
        <TeamActivityModal source={source} teamName={teamName} onClose={() => setOpen(false)} />
      )}
    </>
  )
}
