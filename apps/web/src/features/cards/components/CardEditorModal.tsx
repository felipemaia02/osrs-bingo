import { useState, type FormEvent, type ReactNode } from 'react'
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined'
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { CardImage } from '../../../components/ui/CardImage'
import { FIELD_CLASS } from '../../../components/ui/fieldClass'
import { FormModal } from '../../../components/ui/FormModal'
import {
  CARD_DIFFICULTIES,
  cardErrorKey,
  cardToForm,
  emptyForm,
  toRevisionPayload,
  type CardForm,
  cardSlug,
} from '../cardForm'
import { cardImageUrl } from '../artwork'
import { ArtworkField } from './ArtworkField'
import { DropListEditor } from './DropListEditor'
import { OptionalDataChecklist } from './OptionalDataChecklist'
import { TimeEstimateEditor } from './TimeEstimateEditor'
import { useCardMutations } from '../hooks/useCards'
import {
  CARD_CATEGORIES,
  type CardCreatePayload,
  type CardDifficulty,
  type CardSummary,
} from '../types'

const FIELD = `${FIELD_CLASS} font-normal`
const TEXTAREA = `${FIELD} resize-y py-2`
// The API's limit for a tile's rules (feature 113).
const RULES_MAX_LENGTH = 2000

function Field({
  label,
  hint,
  wide,
  children,
}: {
  label: string
  hint?: string
  wide?: boolean
  children: ReactNode
}) {
  return (
    <label
      className={`flex flex-col gap-1 text-[13px] font-semibold ${wide ? 'md:col-span-2' : ''}`}
    >
      {label}
      {children}
      {hint && <span className="text-xs font-normal text-rs-muted">{hint}</span>}
    </label>
  )
}

interface CardEditorModalProps {
  /** null creates a new card. */
  card: CardSummary | null
  onSaved: (messageKey: string) => void
  onClose: () => void
}

/** Create a card or publish a new revision (feature 007 rules); errors stay inside. */
export function CardEditorModal({ card, onSaved, onClose }: CardEditorModalProps) {
  const { t } = useTranslation()
  const mutations = useCardMutations()
  const [form, setForm] = useState<CardForm>(() => (card ? cardToForm(card) : emptyForm()))
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const pending =
    mutations.create.isPending ||
    mutations.revise.isPending ||
    mutations.resolveImage.isPending ||
    mutations.uploadArtwork.isPending

  function update<K extends keyof CardForm>(key: K, value: CardForm[K]) {
    setForm((current) => ({ ...current, [key]: value }))
  }

  async function resolveImage() {
    if (!form.wikiArticle.trim()) return
    setErrorKey(null)
    try {
      update('wikiImage', await mutations.resolveImage.mutateAsync(form.wikiArticle.trim()))
    } catch {
      setErrorKey('cards.errors.wiki')
    }
  }

  async function uploadArtwork(file: File) {
    setErrorKey(null)
    try {
      const uploaded = await mutations.uploadArtwork.mutateAsync(file)
      update('artwork', { ...uploaded, artist: form.artwork?.artist ?? null })
    } catch {
      setErrorKey('cards.errors.artwork')
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    setErrorKey(null)
    const revision = toRevisionPayload(form)
    if (!revision) {
      setErrorKey('cards.errors.drops')
      return
    }
    try {
      if (card)
        await mutations.revise.mutateAsync({
          cardId: card.id,
          expectedRevision: card.current_revision,
          payload: revision,
        })
      else
        await mutations.create.mutateAsync({
          ...revision,
          slug: cardSlug(form.name),
        } as CardCreatePayload)
      onSaved(card ? 'cards.feedback.revised' : 'cards.feedback.created')
    } catch (error) {
      setErrorKey(cardErrorKey(error))
    }
  }

  return (
    <FormModal
      title={t(card ? 'cards.form.reviseTitle' : 'cards.form.createTitle')}
      busy={pending}
      onClose={onClose}
    >
      {errorKey && (
        <p
          role="alert"
          className="mb-4 mt-0 rounded-sm border border-rs-danger/60 bg-rs-danger-bg p-3 text-sm"
        >
          {t(errorKey)}
        </p>
      )}
      <form onSubmit={(event) => void submit(event)}>
        <fieldset disabled={pending} className="m-0 grid min-w-0 gap-4 border-0 p-0 md:grid-cols-2">
          <Field label={t('cards.form.name')}>
            <input
              required
              value={form.name}
              onChange={(event) => update('name', event.target.value)}
              className={FIELD}
            />
          </Field>
          <Field label={t('cards.form.difficulty')}>
            <select
              value={form.difficulty}
              onChange={(event) => update('difficulty', event.target.value as CardDifficulty)}
              className={FIELD}
            >
              {CARD_DIFFICULTIES.map((difficulty) => (
                <option key={difficulty} value={difficulty}>
                  {t(`tile.tier.${difficulty}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('cards.form.score')}>
            <input
              required
              type="number"
              min="0"
              step="0.5"
              value={form.tileScore}
              onChange={(event) => update('tileScore', event.target.value)}
              className={FIELD}
            />
          </Field>
          <Field label={t('cards.form.requirement')}>
            <input
              required
              type="number"
              min="0.01"
              step="any"
              value={form.requirement}
              onChange={(event) => update('requirement', event.target.value)}
              className={FIELD}
            />
          </Field>
          <Field label={t('cards.form.description')} wide>
            <textarea
              value={form.description}
              onChange={(event) => update('description', event.target.value)}
              className={TEXTAREA}
            />
          </Field>
          <Field label={t('cards.form.rules')} hint={t('cards.form.rulesHint')} wide>
            <textarea
              value={form.rules}
              maxLength={RULES_MAX_LENGTH}
              onChange={(event) => update('rules', event.target.value)}
              className={TEXTAREA}
            />
          </Field>
          <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0 md:col-span-2">
            <legend className="mb-1 p-0 text-[13px] font-semibold">
              {t('cards.form.categories')}
            </legend>
            <span className="flex flex-wrap gap-1.5">
              {CARD_CATEGORIES.map((category) => {
                const checked = form.categories.includes(category)
                return (
                  <label
                    key={category}
                    className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-2xl border px-2.5 text-[13px] ${
                      checked
                        ? 'border-rs-gold bg-rs-raised text-rs-gold-bright'
                        : 'border-rs-border bg-rs-inset'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        update(
                          'categories',
                          checked
                            ? form.categories.filter((item) => item !== category)
                            : [...form.categories, category],
                        )
                      }
                      className="accent-rs-gold"
                    />
                    {t(`cards.category.${category}`)}
                  </label>
                )
              })}
            </span>
          </fieldset>
          <OptionalDataChecklist
            form={form}
            onChange={(changes) => setForm((current) => ({ ...current, ...changes }))}
          />
          <DropListEditor
            rows={form.drops}
            onChange={(drops) => update('drops', drops)}
            requirement={form.requirement}
            points={form.tileScore}
            cardName={form.name}
            showRates={form.hasDropRates}
          />
          {form.hasTimeEstimate && (
            <TimeEstimateEditor
              form={form}
              onChange={(changes) => setForm((current) => ({ ...current, ...changes }))}
            />
          )}
          <div className="flex flex-col gap-2 md:col-span-2">
            <Field label={t('cards.form.wikiArticle')}>
              <span className="flex gap-2">
                <input
                  value={form.wikiArticle}
                  onChange={(event) => update('wikiArticle', event.target.value)}
                  className={`${FIELD} min-w-0 flex-1`}
                />
                <Button
                  disabled={pending || !form.wikiArticle.trim()}
                  onClick={() => void resolveImage()}
                >
                  <AddPhotoAlternateOutlinedIcon fontSize="small" aria-hidden="true" />
                  {t('cards.form.resolveImage')}
                </Button>
              </span>
            </Field>
            <ArtworkField
              artwork={form.artwork}
              busy={pending}
              uploading={mutations.uploadArtwork.isPending}
              onUpload={(file) => void uploadArtwork(file)}
              onArtist={(artist) =>
                form.artwork && update('artwork', { ...form.artwork, artist: artist || null })
              }
              onRemove={() => update('artwork', null)}
            />
            <span className="flex items-center gap-3 text-xs text-rs-muted">
              <CardImage
                name={form.name || '?'}
                imageUrl={cardImageUrl({ artwork: form.artwork, wiki_image: form.wikiImage })}
                className="size-16 shrink-0"
              />
              {form.artwork
                ? t('cards.artwork.inUse')
                : form.wikiImage
                  ? form.wikiImage.file_name
                  : t('cards.form.fallbackImage')}
            </span>
          </div>
          <div className="flex flex-col gap-3 rounded-[3px] border border-rs-border bg-rs-inset p-3 md:col-span-2">
            <label className="flex items-start gap-2.5 text-[13px]">
              <input
                type="checkbox"
                checked={form.requiresPreverification}
                onChange={(event) => {
                  // The note is the pre-verification instructions: it only exists when required.
                  update('requiresPreverification', event.target.checked)
                  if (!event.target.checked) update('ruleNote', '')
                }}
                className="mt-0.5 size-[18px] shrink-0 accent-rs-gold"
              />
              <span className="flex flex-col gap-0.5">
                <strong>{t('cards.form.requiresPreverification')}</strong>
                <span className="text-rs-muted">{t('cards.form.requiresPreverificationHint')}</span>
              </span>
            </label>
            {form.requiresPreverification && (
              <Field label={t('cards.form.preverificationNote')}>
                <textarea
                  required
                  rows={3}
                  value={form.ruleNote}
                  onChange={(event) => update('ruleNote', event.target.value)}
                  placeholder={t('cards.form.preverificationNotePlaceholder')}
                  className={TEXTAREA}
                />
              </Field>
            )}
            <label className="flex items-start gap-2.5 text-[13px]">
              <input
                type="checkbox"
                checked={form.collectsBoardDrops}
                onChange={(event) => update('collectsBoardDrops', event.target.checked)}
                className="mt-0.5 size-[18px] shrink-0 accent-rs-gold"
              />
              <span className="flex flex-col gap-0.5">
                <strong>{t('cards.form.collectsBoardDrops')}</strong>
                <span className="text-rs-muted">{t('cards.form.collectsBoardDropsHint')}</span>
              </span>
            </label>
          </div>
          <Field label={t('cards.form.changeReason')} wide>
            <input
              required
              value={form.changeReason}
              onChange={(event) => update('changeReason', event.target.value)}
              className={FIELD}
            />
          </Field>
          <div className="flex justify-end gap-2 md:col-span-2">
            <Button onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" variant="primary">
              <SaveOutlinedIcon fontSize="small" aria-hidden="true" />
              {t(pending ? 'common.saving' : 'common.save')}
            </Button>
          </div>
        </fieldset>
      </form>
    </FormModal>
  )
}
