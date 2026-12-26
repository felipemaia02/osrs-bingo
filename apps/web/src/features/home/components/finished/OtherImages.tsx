import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LoadingImage } from '../../../../components/ui/LoadingImage'
import { podiumInfographicUrl } from '../../../infographics/imageUrls'
import type { TitledImage } from '../../../infographics/types'

function Figure({ eventId, image }: { eventId: string; image: TitledImage }) {
  const { t } = useTranslation()
  const [failed, setFailed] = useState(false)
  if (failed) return null
  const url = podiumInfographicUrl(eventId, image)
  return (
    <li className="min-w-0">
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        title={t('podium.fullSize')}
        className="flex h-full flex-col gap-2 rounded border border-rs-border bg-rs-inset p-2 text-rs-text hover:border-rs-gold-bright"
      >
        <span className="block min-h-40 flex-1">
          <LoadingImage
            lazy
            src={url}
            alt=""
            onFail={() => setFailed(true)}
            className="h-auto max-w-full object-contain"
          />
        </span>
        <strong className="break-words text-center text-sm">{image.title}</strong>
      </a>
    </li>
  )
}

/** GP, top scorers and similar, in the administrators' order (feature 126). */
export function OtherImages({ eventId, images }: { eventId: string; images: TitledImage[] }) {
  const { t } = useTranslation()
  if (!images.length) return null
  return (
    <section aria-labelledby="finished-images" className="flex flex-col gap-3">
      <h3 id="finished-images" className="m-0 font-display text-xl text-rs-gold-bright">
        {t('podium.images')}
      </h3>
      <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
        {images.map((image) => (
          <Figure key={image.id} eventId={eventId} image={image} />
        ))}
      </ul>
    </section>
  )
}
