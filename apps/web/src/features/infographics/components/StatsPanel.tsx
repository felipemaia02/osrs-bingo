import { useState } from 'react'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog'
import { infographicErrorKey } from '../errors'
import { useInfographicMutations, useInfographics } from '../hooks/useInfographics'
import type { TitledImage } from '../types'
import { PagePart } from './PagePart'
import { StatList } from './StatList'
import { StatModal } from './StatModal'

/** The "Interesting stats" tab: as many titled images as wanted (127). */
export function StatsPanel({ eventId }: { eventId: string }) {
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
    <PagePart
      title={t('podium.tabs.stats')}
      description={t('infographics.stats.description')}
      count={images.length}
      action={
        <Button
          variant="primary"
          className="max-md:w-full"
          disabled={!infographics.data}
          onClick={() => {
            start()
            setForm({ image: null })
          }}
        >
          <AddOutlinedIcon fontSize="small" aria-hidden="true" />
          {t('infographics.stats.add')}
        </Button>
      }
    >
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
        <StatList
          eventId={eventId}
          images={images}
          busy={reorder.isPending}
          onReorder={(ids) => {
            start()
            reorder.mutate({ eventId, ids }, { onError })
          }}
          onEdit={(image) => {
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
        <StatModal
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
    </PagePart>
  )
}
