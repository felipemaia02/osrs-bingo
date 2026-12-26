import { useState, type ReactNode } from 'react'
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined'
import { useTranslation } from 'react-i18next'
import { LoadingImage } from '../../../components/ui/LoadingImage'
import { useInfographicMutations, useInfographics } from '../hooks/useInfographics'
import { adminInfographicUrl } from '../imageUrls'
import type { FixedImage, FixedSlot } from '../types'
import { ImageModal } from './ImageModal'
import { PagePart } from './PagePart'

function SlotButton({
  eventId,
  name,
  image,
  disabled,
  onOpen,
}: {
  eventId: string
  name: string
  image: FixedImage | undefined
  disabled: boolean
  onOpen: () => void
}) {
  const { t } = useTranslation()
  const [broken, setBroken] = useState(false)
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={t(image ? 'infographics.editOf' : 'infographics.addOf', { name })}
      disabled={disabled}
      onClick={onOpen}
      className="flex h-44 w-full min-w-0 flex-col items-center justify-center gap-2 overflow-hidden rounded-[3px] border border-dashed border-rs-border bg-rs-inset p-2 text-[13px] text-rs-text hover:border-rs-gold-bright disabled:opacity-50"
    >
      {image && !broken ? (
        <span className="block min-h-0 w-full flex-1">
          <LoadingImage
            src={adminInfographicUrl(eventId, image)}
            alt=""
            onFail={() => setBroken(true)}
            className="max-h-full max-w-full object-contain"
          />
        </span>
      ) : (
        <AddPhotoAlternateOutlinedIcon className="text-rs-gold" aria-hidden="true" />
      )}
      {t(
        broken ? 'infographics.unavailable' : image ? 'infographics.edit' : 'infographics.pickOne',
      )}
    </button>
  )
}

/** A tab of the page made of one image per slot (127). */
export function FixedImagesPart({
  eventId,
  title,
  description,
  slots,
  state,
  children,
}: {
  eventId: string
  title: string
  description: string
  /** With their labels, when the tab has more than one. */
  slots: { slot: FixedSlot; label?: string }[]
  /** Replaces the image count, for a tab with more than images. */
  state?: ReactNode
  /** Shown above the images. */
  children?: ReactNode
}) {
  const infographics = useInfographics(eventId)
  const { saveFixed } = useInfographicMutations(eventId)
  const [editing, setEditing] = useState<FixedSlot | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const imageOf = (slot: FixedSlot) => infographics.data?.fixed.find((item) => item.slot === slot)
  const nameOf = (slot: FixedSlot) => {
    const label = slots.find((item) => item.slot === slot)?.label
    return label ? `${title} · ${label}` : title
  }
  return (
    <PagePart
      title={title}
      description={description}
      state={state}
      count={slots.filter(({ slot }) => imageOf(slot)).length}
    >
      {children}
      {feedback && (
        <p role="status" className="m-0 text-sm text-rs-success-text">
          {feedback}
        </p>
      )}
      <div className={`grid gap-3 ${slots.length > 1 ? 'sm:grid-cols-2' : ''}`}>
        {slots.map(({ slot, label }) => (
          <div key={slot} className="flex min-w-0 flex-col gap-1.5">
            {label && <strong className="text-sm">{label}</strong>}
            <SlotButton
              key={imageOf(slot)?.version ?? 'none'}
              eventId={eventId}
              name={nameOf(slot)}
              image={imageOf(slot)}
              disabled={!infographics.data}
              onOpen={() => {
                setFeedback(null)
                setEditing(slot)
              }}
            />
          </div>
        ))}
      </div>
      {editing && (
        <ImageModal
          eventId={eventId}
          name={nameOf(editing)}
          image={imageOf(editing)}
          send={(image) => saveFixed.mutateAsync({ eventId, slot: editing, image })}
          onDone={(message) => {
            setEditing(null)
            setFeedback(message)
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </PagePart>
  )
}
