import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../../components/ui/Badge'

/** A drop players must send themselves: DropTracker doesn't pick it up (feature 116). */
export function ManualDropBadge() {
  const { t } = useTranslation()
  return (
    <span title={t('cards.drops.manualSubmissionHint')} className="inline-flex">
      <Badge tone="gold">
        <PhotoCameraOutlinedIcon sx={{ fontSize: 13 }} aria-hidden="true" />
        {t('cards.drops.manualBadge')}
      </Badge>
    </span>
  )
}
