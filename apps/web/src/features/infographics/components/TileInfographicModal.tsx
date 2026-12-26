import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import { LoadingImage } from '../../../components/ui/LoadingImage'
import { infographicErrorKey } from '../errors'
import { useInfographicMutations } from '../hooks/useInfographics'
import { adminInfographicUrl } from '../imageUrls'
import { imageProblem } from '../matching'
import type { TileInfographic } from '../types'
import { FileDrop } from './FileDrop'

interface TileInfographicModalProps {
  eventId: string
  teamId: string
  position: number
  /** "Team · tile", also used in the messages. */
  name: string
  infographic: TileInfographic | undefined
  onDone: (message: string) => void
  onClose: () => void
}

/** One team's infographic on one tile: see, send, replace or remove (126). Any file name fits. */
export function TileInfographicModal({
  eventId,
  teamId,
  position,
  name,
  infographic,
  onDone,
  onClose,
}: TileInfographicModalProps) {
  const { t } = useTranslation()
  const { saveTile, remove } = useInfographicMutations(eventId)
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [broken, setBroken] = useState(false)
  const busy = saveTile.isPending || remove.isPending
  const onError = (error: unknown) => setErrorKey(infographicErrorKey(error))

  const send = ([image]: File[]) => {
    const problem = imageProblem(image)
    setErrorKey(problem && `infographics.problems.${problem}`)
    if (problem) return
    saveTile.mutate(
      { eventId, teamId, position, image },
      { onSuccess: () => onDone(t('infographics.saved', { name })), onError },
    )
  }

  return (
    <FormModal title={name} busy={busy} onClose={onClose}>
      <div className="flex flex-col gap-4">
        {infographic && !broken && (
          <a
            href={adminInfographicUrl(eventId, infographic)}
            target="_blank"
            rel="noreferrer"
            title={t('podium.fullSize')}
            className="block min-h-40 rounded-[3px] bg-rs-inset"
          >
            <LoadingImage
              src={adminInfographicUrl(eventId, infographic)}
              alt={t('infographics.imageOf', { name })}
              onFail={() => setBroken(true)}
              className="h-auto max-h-[50dvh] max-w-full object-contain"
            />
          </a>
        )}
        {broken && <p className="m-0 text-sm text-rs-muted">{t('infographics.unavailable')}</p>}
        <FileDrop
          label={t('infographics.file')}
          hint={t(infographic ? 'infographics.replaceHint' : 'infographics.fileHint')}
          disabled={busy}
          onFiles={send}
        />
        {errorKey && (
          <p role="alert" className="m-0 text-sm text-rs-danger-text">
            {t(errorKey)}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {infographic &&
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
                      { eventId, id: infographic.id },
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
