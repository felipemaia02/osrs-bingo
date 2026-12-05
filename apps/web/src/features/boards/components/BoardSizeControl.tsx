import GridViewOutlinedIcon from '@mui/icons-material/GridViewOutlined'
import { useTranslation } from 'react-i18next'
import { FIELD_CLASS } from '../../../components/ui/fieldClass'
import { BOARD_SIDES, type BoardShape } from '../draft'

interface BoardSizeControlProps {
  shape: BoardShape
  editable: boolean
  onChange: (shape: BoardShape) => void
}

/** Rows × columns pickers (3–10 each, feature 089) while the event is a draft; read-only text
 * otherwise. */
export function BoardSizeControl({ shape, editable, onChange }: BoardSizeControlProps) {
  const { t } = useTranslation()
  if (!editable) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[13px] text-rs-muted">
        <GridViewOutlinedIcon sx={{ fontSize: 16 }} aria-hidden="true" />
        {t('boards.size.label')}{' '}
        <strong className="text-rs-text">{t('boards.size.dimensions', { ...shape })}</strong>
      </span>
    )
  }
  // Two short pickers side by side, so the field doesn't stretch to the full width.
  const field = `${FIELD_CLASS.replace('w-full', 'w-auto')} font-normal`
  const picker = (side: keyof BoardShape) => (
    <label className="inline-flex items-center gap-1.5 text-[13px] text-rs-muted">
      {t(`boards.size.${side}`)}
      <select
        value={shape[side]}
        onChange={(event) => onChange({ ...shape, [side]: Number(event.target.value) })}
        className={field}
      >
        {BOARD_SIDES.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
    </label>
  )
  return (
    <div
      role="group"
      aria-label={t('boards.size.label')}
      className="flex flex-wrap items-center gap-2"
    >
      <span className="text-[13px] text-rs-muted">{t('boards.size.label')}</span>
      {picker('rows')}
      <span className="text-[13px] text-rs-muted" aria-hidden="true">
        ×
      </span>
      {picker('columns')}
    </div>
  )
}
