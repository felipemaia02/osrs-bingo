import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import { LoadingImage } from '../../../components/ui/LoadingImage'
import { infographicErrorKey } from '../errors'
import { useInfographicMutations } from '../hooks/useInfographics'
import { adminInfographicUrl } from '../imageUrls'
import { imageProblem } from '../matching'
import { FileDrop } from './FileDrop'

interface ImageModalProps {
  eventId: string
  /** What the image is for, also used in the messages. */
  name: string
  image: { id: string; version: string } | undefined
  send: (file: File) => Promise<unknown>
  onDone: (message: string) => void
  onClose: () => void
}

/** The only image of one place: see, send, replace or remove (126, 127). Any file name fits. */
export function ImageModal({ eventId, name, image, send, onDone, onClose }: ImageModalProps) {
  const { t } = useTranslation()
  const { remove } = useInfographicMutations(eventId)
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [broken, setBroken] = useState(false)
  const [sending, setSending] = useState(false)
  const busy = sending || remove.isPending
  const onError = (error: unknown) => setErrorKey(infographicErrorKey(error))

  const pick = async ([file]: File[]) => {
    const problem = imageProblem(file)
    setErrorKey(problem && `infographics.problems.${problem}`)
    if (problem) return
    setSending(true)
    try {
      await send(file)
      onDone(t('infographics.saved', { name }))
    } catch (error) {
      onError(error)
      setSending(false)
    }
  }

  return (
    <FormModal title={name} busy={busy} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {image && !broken && (
          <a
            href={adminInfographicUrl(eventId, image)}
            target="_blank"
            rel="noreferrer"
            title={t('podium.fullSize')}
            className="block min-h-40 rounded-[3px] bg-rs-inset"
          >
            <LoadingImage
              src={adminInfographicUrl(eventId, image)}
              alt={t('infographics.imageOf', { name })}
              onFail={() => setBroken(true)}
              className="h-auto max-h-[50dvh] max-w-full object-contain"
            />
          </a>
        )}
        {broken && <p className="m-0 text-sm text-rs-muted">{t('infographics.unavailable')}</p>}
        <FileDrop
          label={t('infographics.file')}
          hint={t(image ? 'infographics.replaceHint' : 'infographics.fileHint')}
          disabled={busy}
          onFiles={(files) => void pick(files)}
        />
        {errorKey && (
          <p role="alert" className="m-0 text-sm text-rs-danger-text">
            {t(errorKey)}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {image &&
            (confirming ? (
              <>
                <span className="mr-auto text-sm">{t('infographics.confirmRemove.short')}</span>
                <Button disabled={busy} onClick={() => setConfirming(false)}>
                  {t('common.cancel')}
                </Button>
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={() =>
                    remove.mutate(
                      { eventId, id: image.id },
                      { onSuccess: () => onDone(t('infographics.removed', { name })), onError },
                    )
                  }
                >
                  {t('infographics.confirmRemove.yes')}
                </Button>
              </>
            ) : (
              <Button
                variant="danger"
                className="mr-auto"
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                {t('infographics.remove')}
              </Button>
            ))}
          {!confirming && (
            <Button disabled={busy} onClick={onClose}>
              {t(busy ? 'common.saving' : 'common.close')}
            </Button>
          )}
        </div>
      </div>
    </FormModal>
  )
}
