import { useState } from 'react'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog'
import { infographicErrorKey } from '../errors'
import { useInfographicMutations, useInfographics } from '../hooks/useInfographics'
import type { TitledImage } from '../types'
import { TitledImageList } from './TitledImageList'
import { TitledImageModal } from './TitledImageModal'

/** GP, top scorers and similar for the end of bingo page, below the tiles by team (126). */
export function TitledImagesPanel({ eventId }: { eventId: string }) {
  const { t } = useTranslation()
  const infographics = useInfographics(eventId)
  const { reorder, remove } = useInfographicMutations(eventId)
  /** `null` image = adding a new one. */
  const [form, setForm] = useState<{ image: TitledImage | null } | null>(null)
  const [removing, setRemoving] = useState<TitledImage | null>(null)
  const [feedback, setFeedback] = useState<string | null>(null)
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const start = () => {
    setFeedback(null)
    setErrorKey(null)
  }
  const onError = (error: unknown) => setErrorKey(infographicErrorKey(error))
  const images = infographics.data?.images ?? []

  return (
    <section
      aria-labelledby="titled-images"
      className="flex flex-col gap-3 rounded border border-rs-border bg-rs-surface p-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-64">
          <h2 id="titled-images" className="m-0 font-display text-lg text-rs-gold-bright">
            {t('infographics.images.title')}
          </h2>
          <span className="text-xs text-rs-muted">{t('infographics.images.description')}</span>
        </div>
        <Button
          className="max-md:w-full"
          disabled={!infographics.data}
          onClick={() => {
            start()
            setForm({ image: null })
          }}
        >
          <AddOutlinedIcon fontSize="small" aria-hidden="true" />
          {t('infographics.images.add')}
        </Button>
      </div>
      {feedback && (
        <p role="status" className="m-0 text-sm text-rs-success-text">
          {feedback}
        </p>
      )}
      {(infographics.isError || (errorKey && !removing)) && (
        <p role="alert" className="m-0 text-sm text-rs-danger-text">
          {t(errorKey ?? 'common.apiError')}
        </p>
      )}
      {images.length > 0 && (
        <TitledImageList
          eventId={eventId}
          images={images}
          busy={reorder.isPending}
          onReorder={(ids) => {
            start()
            reorder.mutate({ eventId, ids }, { onError })
          }}
          onRename={(image) => {
            start()
            setForm({ image })
          }}
          onRemove={(image) => {
            start()
            setRemoving(image)
          }}
        />
      )}
      {form && (
        <TitledImageModal
          eventId={eventId}
          image={form.image}
          onSaved={(name) => {
            setForm(null)
            setFeedback(t('infographics.saved', { name }))
          }}
          onClose={() => setForm(null)}
        />
      )}
      {removing && (
        <ConfirmDialog
          danger
          title={t('infographics.confirmRemove.title')}
          message={t('infographics.confirmRemove.message', { name: removing.title })}
          confirmLabel={t('infographics.remove')}
          busy={remove.isPending}
          error={errorKey && t(errorKey)}
          onConfirm={() =>
            remove.mutate(
              { eventId, id: removing.id },
              {
                onSuccess: () => {
                  setFeedback(t('infographics.removed', { name: removing.title }))
                  setRemoving(null)
                  setErrorKey(null)
                },
                onError,
              },
            )
          }
          onClose={() => {
            setRemoving(null)
            setErrorKey(null)
          }}
        />
      )}
    </section>
  )
}
