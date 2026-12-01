import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useCaptainDraft } from '../hooks/useCaptainDraft'

/** "View draft" for captains (feature 081, FR-005); nothing for anyone else. */
export function CaptainDraftLink() {
  const { t } = useTranslation()
  const { isCaptain } = useCaptainDraft()
  if (!isCaptain) return null
  return (
    <Link
      to="/team/draft"
      className="inline-flex min-h-9 items-center gap-1.5 self-start rounded-[3px] border border-rs-border-strong px-3 text-sm font-semibold text-rs-gold-bright hover:bg-rs-raised"
    >
      <GroupsOutlinedIcon sx={{ fontSize: 18 }} aria-hidden="true" />
      {t('teamHome.viewDraft')}
    </Link>
  )
}
