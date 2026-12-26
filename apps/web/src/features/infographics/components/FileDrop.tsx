import { useRef, useState } from 'react'
import UploadOutlinedIcon from '@mui/icons-material/UploadOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { INFOGRAPHIC_TYPES } from '../matching'

interface FileDropProps {
  label: string
  hint: string
  multiple?: boolean
  disabled: boolean
  onFiles: (files: File[]) => void
}

/** Drop area with a file picker button. */
export function FileDrop({ label, hint, multiple = false, disabled, onFiles }: FileDropProps) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)
  const take = (list: FileList | null) => {
    const files = [...(list ?? [])]
    if (files.length && !disabled) onFiles(multiple ? files : files.slice(0, 1))
  }
  return (
    <div
      onDragOver={(event) => {
        event.preventDefault()
        setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault()
        setOver(false)
        take(event.dataTransfer.files)
      }}
      className={`flex flex-col items-center gap-2 rounded-[3px] border border-dashed px-3 py-6 text-center ${
        over ? 'border-rs-gold-bright bg-rs-raised' : 'border-rs-gold bg-rs-inset'
      }`}
    >
      <input
        ref={input}
        type="file"
        multiple={multiple}
        accept={INFOGRAPHIC_TYPES.join(',')}
        aria-label={label}
        disabled={disabled}
        tabIndex={-1}
        className="sr-only"
        onChange={(change) => {
          take(change.target.files)
          change.target.value = ''
        }}
      />
      <Button disabled={disabled} onClick={() => input.current?.click()}>
        <UploadOutlinedIcon fontSize="small" aria-hidden="true" />
        {t(multiple ? 'infographics.pickMany' : 'infographics.pickOne')}
      </Button>
      <span className="text-[13px] text-rs-muted">{hint}</span>
    </div>
  )
}
