import { useEffect, useMemo, type ChangeEvent } from 'react'
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import { useTranslation } from 'react-i18next'
import { ACCEPTED_SCREENSHOT_TYPES, MAX_SCREENSHOTS } from '../screenshotFile'

interface ScreenshotsPickerProps {
  files: File[]
  onAdd: (files: File[]) => void
  onRemove: (index: number) => void
}

/** Several screenshots for one submission, added in one or more picks (feature 093). */
export function ScreenshotsPicker({ files, onAdd, onRemove }: ScreenshotsPickerProps) {
  const { t } = useTranslation()
  const previews = useMemo(() => files.map((file) => URL.createObjectURL(file)), [files])
  useEffect(() => () => previews.forEach((url) => URL.revokeObjectURL(url)), [previews])
  const full = files.length >= MAX_SCREENSHOTS

  function pick(change: ChangeEvent<HTMLInputElement>) {
    onAdd(Array.from(change.target.files ?? []))
    // Lets the player pick the same file again after removing it.
    change.target.value = ''
  }

  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex items-baseline justify-between gap-2 text-[13px] font-semibold">
        {t('submissions.form.screenshots')}
        <span className="text-xs font-normal text-rs-muted">
          {t('submissions.form.screenshotCount', { count: files.length, max: MAX_SCREENSHOTS })}
        </span>
      </span>
      <label
        className={`flex min-h-11 items-center justify-center gap-2 rounded-[3px] border border-dashed border-rs-border-strong bg-rs-inset px-3 py-2 text-sm ${
          full ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
        }`}
      >
        <AddPhotoAlternateOutlinedIcon fontSize="small" aria-hidden="true" />
        {t(files.length ? 'submissions.form.addScreenshots' : 'submissions.form.chooseScreenshots')}
        <input
          type="file"
          multiple
          disabled={full}
          accept={ACCEPTED_SCREENSHOT_TYPES.join(',')}
          onChange={pick}
          className="sr-only"
        />
      </label>
      <span className="text-xs text-rs-muted">
        {t('submissions.form.screenshotsHint', { max: MAX_SCREENSHOTS })}
      </span>
      {files.length > 0 && (
        <ul className="m-0 grid list-none grid-cols-3 gap-2 p-0 sm:grid-cols-5">
          {files.map((file, index) => (
            <li
              key={previews[index]}
              className="relative overflow-hidden rounded-[3px] border border-rs-border bg-rs-inset"
            >
              <img
                src={previews[index]}
                alt={t('submissions.form.previewNumber', { number: index + 1 })}
                title={file.name}
                className="h-20 w-full object-contain"
              />
              <button
                type="button"
                onClick={() => onRemove(index)}
                aria-label={t('submissions.form.removeScreenshot', { number: index + 1 })}
                className="absolute right-0.5 top-0.5 flex h-7 w-7 items-center justify-center rounded-[3px] border border-rs-border bg-rs-raised/90 text-rs-text hover:border-rs-danger hover:text-rs-danger-text"
              >
                <CloseOutlinedIcon sx={{ fontSize: 16 }} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
