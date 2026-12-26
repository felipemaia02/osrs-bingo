import { useState } from 'react'
import ChevronLeftOutlinedIcon from '@mui/icons-material/ChevronLeftOutlined'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'
import { SegmentedControl } from '../../../components/ui/SegmentedControl'

type Width = 'desktop' | 'phone'

/** A frame has its own width, so the page inside lays itself out as on that screen. */
const FRAME_CLASS: Record<Width, string> = {
  desktop: 'w-full min-w-[1280px]',
  phone: 'mx-auto w-[390px] max-w-full border-x border-rs-border',
}

/** What visitors will see on the home page, in desktop or phone width (127 FR-008). */
export function EndOfBingoPreviewPage() {
  const { t } = useTranslation()
  const { eventId = '' } = useParams()
  const [width, setWidth] = useState<Width>('desktop')
  const screen = `/admin/events/${eventId}/end-of-bingo`
  return (
    <div className="flex h-dvh flex-col bg-rs-inset text-rs-text">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-rs-border px-4 py-2.5">
        <Link
          to={screen}
          className="inline-flex min-h-9 items-center gap-0.5 text-[13px] text-rs-gold-bright"
        >
          <ChevronLeftOutlinedIcon sx={{ fontSize: 18 }} aria-hidden="true" />
          {t('endOfBingo.title')}
        </Link>
        <h1 className="m-0 font-display text-lg font-bold text-rs-gold-bright">
          {t('endOfBingo.preview.title')}
        </h1>
        <span className="text-[13px] text-rs-muted max-md:hidden">
          {t('endOfBingo.preview.hint')}
        </span>
        <div className="ml-auto">
          <SegmentedControl<Width>
            label={t('endOfBingo.preview.width')}
            value={width}
            onChange={setWidth}
            options={[
              { value: 'desktop', label: t('endOfBingo.preview.desktop') },
              { value: 'phone', label: t('endOfBingo.preview.phone') },
            ]}
          />
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-x-auto">
        <iframe
          title={t('endOfBingo.preview.title')}
          src={`${screen}/preview/content`}
          className={`block h-full border-0 bg-rs-canvas ${FRAME_CLASS[width]}`}
        />
      </div>
    </div>
  )
}
