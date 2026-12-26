import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LoadingImage } from '../../../../components/ui/LoadingImage'

/** An uploaded image at full width; it opens full size in a new tab (127 FR-005). */
export function ResultImage({ src, alt }: { src: string; alt: string }) {
  const { t } = useTranslation()
  const [failed, setFailed] = useState(false)
  if (failed)
    return (
      <p className="m-0 rounded-[3px] border border-dashed border-rs-border px-3 py-8 text-center text-sm text-rs-muted">
        {t('podium.imageFailed')}
      </p>
    )
  return (
    <a
      href={src}
      target="_blank"
      rel="noreferrer"
      title={t('podium.fullSize')}
      className="block min-h-40 rounded border border-rs-border bg-rs-inset hover:border-rs-gold-bright"
    >
      <LoadingImage
        src={src}
        alt={alt}
        onFail={() => setFailed(true)}
        className="h-auto w-full rounded object-contain"
      />
    </a>
  )
}
