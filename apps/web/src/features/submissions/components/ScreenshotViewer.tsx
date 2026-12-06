import { useEffect, useState } from 'react'
import ChevronLeftOutlinedIcon from '@mui/icons-material/ChevronLeftOutlined'
import ChevronRightOutlinedIcon from '@mui/icons-material/ChevronRightOutlined'
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined'
import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import { LoadingImage } from '../../../components/ui/LoadingImage'

const STEP_KEYS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1 }

/** The image `step` places away from `current`, wrapping around. */
function cycle(current: number, step: number, total: number): number {
  return (current + step + total) % total
}

/** A submission's screenshots shown large in a modal instead of a new tab (feature 056), with
 * previous/next when it has several (feature 093). */
export function ScreenshotViewer({
  urls,
  title,
  onClose,
}: {
  urls: string[]
  title: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  const [failed, setFailed] = useState<ReadonlySet<number>>(new Set())
  const several = urls.length > 1
  const url = urls[index]

  function move(step: number) {
    setIndex((current) => cycle(current, step, urls.length))
  }

  useEffect(() => {
    if (!several) return
    function onKey(event: KeyboardEvent) {
      const step = STEP_KEYS[event.key]
      if (!step) return
      event.preventDefault()
      setIndex((current) => cycle(current, step, urls.length))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [several, urls.length])

  return (
    <FormModal title={title} busy={false} size="xl" onClose={onClose}>
      <div className="flex flex-col gap-3">
        <div className="flex h-[70dvh] items-center justify-center overflow-hidden rounded-[3px] bg-rs-inset">
          {failed.has(index) ? (
            <span className="flex flex-col items-center gap-1 text-sm text-rs-muted">
              <ImageOutlinedIcon aria-hidden="true" />
              {t('submissions.screenshotUnavailable')}
            </span>
          ) : (
            <LoadingImage
              key={url}
              src={url}
              alt={t('submissions.screenshotAlt')}
              onFail={() => setFailed((current) => new Set(current).add(index))}
              className="max-h-full max-w-full object-contain"
            />
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {several ? (
            <div className="flex items-center gap-2">
              <Button
                size="icon"
                onClick={() => move(-1)}
                aria-label={t('submissions.previousScreenshot')}
              >
                <ChevronLeftOutlinedIcon fontSize="small" aria-hidden="true" />
              </Button>
              <span aria-live="polite" className="min-w-14 text-center text-sm font-semibold">
                {t('submissions.imagePosition', { current: index + 1, total: urls.length })}
              </span>
              <Button
                size="icon"
                onClick={() => move(1)}
                aria-label={t('submissions.nextScreenshot')}
              >
                <ChevronRightOutlinedIcon fontSize="small" aria-hidden="true" />
              </Button>
            </div>
          ) : (
            <span />
          )}
          <a
            href={url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-xs text-rs-gold-bright hover:text-rs-gold-hover"
          >
            <OpenInNewOutlinedIcon sx={{ fontSize: 14 }} aria-hidden="true" />
            {t('submissions.openOriginal')}
          </a>
        </div>
      </div>
    </FormModal>
  )
}
