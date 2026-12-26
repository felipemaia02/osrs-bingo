import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { FIELD_CLASS } from '../../../components/ui/fieldClass'
import { FormModal } from '../../../components/ui/FormModal'
import { infographicErrorKey } from '../errors'
import { useInfographicMutations } from '../hooks/useInfographics'
import { imageProblem } from '../matching'
import type { TitledImage } from '../types'
import { FileDrop } from './FileDrop'

const TITLE_MAX_LENGTH = 80

/** Adds a titled image, or changes the title of an existing one. */
export function TitledImageModal({
  eventId,
  image,
  onSaved,
  onClose,
}: {
  eventId: string
  image: TitledImage | null
  onSaved: (title: string) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { add, rename } = useInfographicMutations(eventId)
  const [title, setTitle] = useState(image?.title ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const busy = add.isPending || rename.isPending
  const name = title.trim()

  const pick = ([picked]: File[]) => {
    const problem = imageProblem(picked)
    setErrorKey(problem && `infographics.problems.${problem}`)
    if (!problem) setFile(picked)
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setErrorKey(null)
    try {
      if (image) await rename.mutateAsync({ eventId, id: image.id, title: name })
      else await add.mutateAsync({ eventId, title: name, image: file! })
      onSaved(name)
    } catch (error) {
      setErrorKey(infographicErrorKey(error))
    }
  }

  return (
    <FormModal
      size="sm"
      title={t(image ? 'infographics.images.rename' : 'infographics.images.add')}
      busy={busy}
      onClose={onClose}
    >
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm">
          {t('infographics.images.name')}
          <input
            required
            maxLength={TITLE_MAX_LENGTH}
            value={title}
            onChange={(change) => setTitle(change.target.value)}
            className={FIELD_CLASS}
          />
        </label>
        {!image && (
          <FileDrop
            label={t('infographics.images.file')}
            hint={file?.name ?? t('infographics.images.hint')}
            disabled={busy}
            onFiles={pick}
          />
        )}
        {errorKey && (
          <p role="alert" className="m-0 text-sm text-rs-danger-text">
            {t(errorKey)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={busy || !name || (!image && !file)}>
            {t(busy ? 'common.saving' : 'common.save')}
          </Button>
        </div>
      </form>
    </FormModal>
  )
}
