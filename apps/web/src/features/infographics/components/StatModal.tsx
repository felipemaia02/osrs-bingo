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

/** One of the stat's two images, with what it is for. */
function StatImageField({
  kind,
  file,
  hint,
  disabled,
  onPick,
}: {
  kind: 'card' | 'infographic'
  file: File | null
  hint: string
  disabled: boolean
  onPick: (file: File) => void
}) {
  const { t } = useTranslation()
  const [problem, setProblem] = useState<string | null>(null)
  const label = t(`infographics.stats.${kind}`)
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      <span>
        {label}
        <span className="block text-xs text-rs-muted">
          {t(`infographics.stats.${kind}Purpose`)}
        </span>
      </span>
      <FileDrop
        label={label}
        hint={file?.name ?? hint}
        disabled={disabled}
        onFiles={([picked]) => {
          const found = imageProblem(picked)
          setProblem(found)
          if (!found) onPick(picked)
        }}
      />
      {problem && (
        <span role="alert" className="text-rs-danger-text">
          {t(`infographics.problems.${problem}`)}
        </span>
      )}
    </div>
  )
}

/** Adds an interesting stat, or changes the title or the images of an existing one (127). */
export function StatModal({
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
  const { saveStat } = useInfographicMutations(eventId)
  const [title, setTitle] = useState(image?.title ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [card, setCard] = useState<File | null>(null)
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const busy = saveStat.isPending
  const name = title.trim()

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setErrorKey(null)
    try {
      await saveStat.mutateAsync({ eventId, id: image?.id ?? null, title: name, image: file, card })
      onSaved(name)
    } catch (error) {
      setErrorKey(infographicErrorKey(error))
    }
  }

  return (
    <FormModal
      size="sm"
      title={t(image ? 'infographics.stats.edit' : 'infographics.stats.add')}
      busy={busy}
      onClose={onClose}
    >
      <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5 text-sm">
          {t('infographics.stats.name')}
          <input
            required
            maxLength={TITLE_MAX_LENGTH}
            value={title}
            onChange={(change) => setTitle(change.target.value)}
            className={FIELD_CLASS}
          />
        </label>
        <StatImageField
          kind="card"
          file={card}
          hint={t(image?.card_version ? 'infographics.replaceHint' : 'infographics.stats.hint')}
          disabled={busy}
          onPick={setCard}
        />
        <StatImageField
          kind="infographic"
          file={file}
          hint={t(image ? 'infographics.replaceHint' : 'infographics.stats.hint')}
          disabled={busy}
          onPick={setFile}
        />
        {errorKey && (
          <p role="alert" className="m-0 text-sm text-rs-danger-text">
            {t(errorKey)}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={busy || !name || (!image && !(file && card))}
          >
            {t(busy ? 'common.saving' : 'common.save')}
          </Button>
        </div>
      </form>
    </FormModal>
  )
}
