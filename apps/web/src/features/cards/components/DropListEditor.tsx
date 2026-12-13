import { useState } from 'react'
import AddOutlinedIcon from '@mui/icons-material/AddOutlined'
import CheckCircleOutlineOutlinedIcon from '@mui/icons-material/CheckCircleOutlineOutlined'
import CloseOutlinedIcon from '@mui/icons-material/CloseOutlined'
import ContentPasteOutlinedIcon from '@mui/icons-material/ContentPasteOutlined'
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined'
import { useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { searchItems } from '../api/cardsApi'
import {
  MIN_EXACT_QUANTITY,
  dropsNeeded,
  isLinked,
  newDropRow,
  normalizeName,
  parsePastedDrops,
  type DropRow,
} from '../cardForm'
import type { ItemOption } from '../types'
import { ItemIcon, ItemPicker } from './ItemPicker'
import { useWikiRatesImport } from '../hooks/useWikiRatesImport'
import { WikiRatesButton, WikiRatesResult } from './WikiRatesImport'

const SUMMARY_EXAMPLES = 3

interface DropListEditorProps {
  rows: DropRow[]
  onChange: (rows: DropRow[]) => void
  requirement: string
  points: string
  /** The card's name: the wiki's drop sources are matched against it (060 rev 2). */
  cardName: string
  /** Feature 075: the rate column and the wiki import only show when the card has rates. */
  showRates: boolean
}

/** Accepted drops as rows picked from OSRS items (feature 033). */
export function DropListEditor({
  rows,
  onChange,
  requirement,
  points,
  cardName,
  showRates,
}: DropListEditorProps) {
  const { t } = useTranslation()
  const [pasting, setPasting] = useState(false)
  const [pasted, setPasted] = useState('')
  const [pasteNote, setPasteNote] = useState<string | null>(null)
  const [pasteBusy, setPasteBusy] = useState(false)
  const queryClient = useQueryClient()
  const wiki = useWikiRatesImport(cardName, rows, onChange)

  const update = (uid: string, changes: Partial<DropRow>) =>
    onChange(rows.map((row) => (row.uid === uid ? { ...row, ...changes } : row)))
  const remove = (uid: string) => {
    const left = rows.filter((row) => row.uid !== uid)
    onChange(left.length ? left : [newDropRow()])
  }
  const pick = (uid: string, option: ItemOption) =>
    update(uid, {
      name: option.label,
      itemIds: option.item_ids,
      matchByName: option.any_version,
      iconUrl: option.icon_url,
    })

  async function linkByName(name: string): Promise<ItemOption | null> {
    const text = name.trim()
    const result = await queryClient.fetchQuery({
      queryKey: ['osrs-items', text.toLocaleLowerCase()],
      queryFn: () => searchItems(text),
    })
    return (
      result.items.find(
        (option) => option.any_version && normalizeName(option.name) === normalizeName(text),
      ) ?? null
    )
  }

  async function applyPaste() {
    const lines = parsePastedDrops(pasted)
    if (!lines.length) return
    setPasteBusy(true)
    try {
      const found = await Promise.all(lines.map((line) => linkByName(line.name).catch(() => null)))
      const kept = rows.filter(
        (row) =>
          row.name.trim() &&
          !lines.some((line) => normalizeName(line.name) === normalizeName(row.name)),
      )
      const added = lines.map((line, index) => {
        const option = found[index]
        const existing = rows.find((row) => normalizeName(row.name) === normalizeName(line.name))
        return newDropRow({
          ...(existing ?? {}),
          uid: existing?.uid ?? newDropRow().uid,
          name: option?.label ?? line.name,
          itemIds: option?.item_ids ?? [],
          matchByName: true,
          iconUrl: option?.icon_url ?? null,
          weight: line.weight,
        })
      })
      onChange([...kept, ...added])
      const missing = found.filter((option) => !option).length
      setPasteNote(missing ? t('cards.drops.pasteMissing', { count: missing }) : null)
      setPasted('')
      setPasting(false)
    } finally {
      setPasteBusy(false)
    }
  }

  const examples = rows
    .filter((row) => row.name.trim())
    .map((row) => ({ name: row.name.trim(), needed: dropsNeeded(requirement, row.weight) }))
    .filter((item): item is { name: string; needed: number } => item.needed !== null)
    .slice(0, SUMMARY_EXAMPLES)

  return (
    <div className="flex flex-col gap-2 md:col-span-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold">{t('cards.drops.title')}</span>
        <span className="flex flex-wrap justify-end gap-2">
          {showRates && <WikiRatesButton wiki={wiki} />}
          <Button size="sm" onClick={() => setPasting(!pasting)} aria-expanded={pasting}>
            <ContentPasteOutlinedIcon sx={{ fontSize: 16 }} aria-hidden="true" />
            {t('cards.drops.paste')}
          </Button>
        </span>
      </div>
      {pasting && (
        <div className="flex flex-col gap-2 rounded-[3px] border border-rs-border bg-rs-inset p-3">
          <label className="flex flex-col gap-1 text-[13px]">
            {t('cards.drops.pasteHint')}
            <textarea
              rows={4}
              value={pasted}
              onChange={(event) => setPasted(event.target.value)}
              placeholder={"Hydra's claw | 3\nHydra's leather | 2"}
              className="min-h-20 resize-y rounded-[3px] border border-rs-border bg-rs-surface px-2.5 py-2 text-sm text-rs-text outline-none focus:border-rs-gold"
            />
          </label>
          <span className="flex justify-end">
            <Button
              size="sm"
              variant="primary"
              disabled={pasteBusy || !pasted.trim()}
              onClick={() => void applyPaste()}
            >
              {t(pasteBusy ? 'common.loading' : 'cards.drops.pasteApply')}
            </Button>
          </span>
        </div>
      )}
      {showRates && <WikiRatesResult wiki={wiki} />}
      {pasteNote && (
        <p role="status" className="m-0 text-xs text-rs-gold-bright">
          {pasteNote}
        </p>
      )}
      <ul className="m-0 flex list-none flex-col gap-2 p-0">
        {rows.map((row, index) => (
          <DropRowItem
            key={row.uid}
            row={row}
            position={index + 1}
            onType={(name) =>
              update(row.uid, { name, itemIds: [], matchByName: true, iconUrl: null })
            }
            onPick={(option) => pick(row.uid, option)}
            onWeight={(weight) => update(row.uid, { weight })}
            onRate={showRates ? (dropRate) => update(row.uid, { dropRate }) : null}
            onExactQuantity={(exactQuantity) => update(row.uid, { exactQuantity })}
            onOnlyFrom={(onlyFrom) => update(row.uid, { onlyFrom })}
            onManualSubmission={(manualSubmission) => update(row.uid, { manualSubmission })}
            onRemove={() => remove(row.uid)}
          />
        ))}
      </ul>
      <span>
        <Button size="sm" onClick={() => onChange([...rows, newDropRow()])}>
          <AddOutlinedIcon sx={{ fontSize: 16 }} aria-hidden="true" />
          {t('cards.drops.add')}
        </Button>
      </span>
      {examples.length > 0 && Number(points) >= 0 && (
        <p className="m-0 text-xs text-rs-muted">
          {t('cards.drops.summary', { requirement, points })}{' '}
          {t('cards.drops.summaryExamples', {
            examples: examples
              .map((item) => t('cards.drops.example', { count: item.needed, name: item.name }))
              .join(t('cards.drops.or')),
          })}
        </p>
      )}
    </div>
  )
}

function DropRowItem({
  row,
  position,
  onType,
  onPick,
  onWeight,
  onRate,
  onExactQuantity,
  onOnlyFrom,
  onManualSubmission,
  onRemove,
}: {
  row: DropRow
  position: number
  onType: (name: string) => void
  onPick: (option: ItemOption) => void
  onWeight: (weight: string) => void
  /** null hides the rate input (card without drop rates, 075). */
  onRate: ((dropRate: string) => void) | null
  onExactQuantity: (exactQuantity: string) => void
  onOnlyFrom: (onlyFrom: string) => void
  onManualSubmission: (manualSubmission: boolean) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const linked = isLinked(row)
  const named = row.name.trim()
  const label = named || t('cards.drops.unnamed', { position })
  return (
    <li className="flex flex-col gap-1.5 rounded-[3px] border border-rs-border/70 bg-rs-surface p-2">
      <div className="flex flex-col gap-1.5 md:flex-row md:items-center">
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <ItemIcon url={row.iconUrl} name={row.name} />
          <ItemPicker
            value={row.name}
            label={t('cards.drops.item', { position })}
            onType={onType}
            onPick={onPick}
          />
        </span>
        <span className="flex items-center gap-2">
          {named &&
            (linked ? (
              <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-rs-success-text">
                <CheckCircleOutlineOutlinedIcon sx={{ fontSize: 15 }} aria-hidden="true" />
                {t('cards.drops.linked')}
              </span>
            ) : (
              <span
                title={t('cards.drops.manualHint')}
                className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-rs-gold-bright"
              >
                <WarningAmberOutlinedIcon sx={{ fontSize: 15 }} aria-hidden="true" />
                {t('cards.drops.manual')}
              </span>
            ))}
          <label className="flex items-center gap-1.5 text-xs text-rs-muted">
            {t('cards.drops.progress')}
            <input
              type="number"
              min="0.01"
              step="any"
              required
              aria-label={t('cards.drops.progressFor', { name: label })}
              value={row.weight}
              onChange={(event) => onWeight(event.target.value)}
              className="min-h-9 w-20 rounded-[3px] border border-rs-border bg-rs-inset px-2 text-sm text-rs-text outline-none focus:border-rs-gold"
            />
          </label>
          {onRate && (
            <label className="flex items-center gap-1 whitespace-nowrap text-xs text-rs-muted">
              {t('cards.drops.rate')}
              <input
                type="text"
                inputMode="text"
                maxLength={40}
                placeholder="1/128"
                aria-label={t('cards.drops.rateFor', { name: label })}
                value={row.dropRate}
                onChange={(event) => onRate(event.target.value)}
                className="min-h-9 w-20 rounded-[3px] border border-rs-border bg-rs-inset px-2 text-sm text-rs-text outline-none focus:border-rs-gold"
              />
            </label>
          )}
          <label
            title={t('cards.drops.exactHint')}
            className="flex items-center gap-1 whitespace-nowrap text-xs text-rs-muted"
          >
            {t('cards.drops.exact')}
            <input
              type="number"
              min={MIN_EXACT_QUANTITY}
              step="1"
              placeholder={t('cards.drops.exactAny')}
              aria-label={t('cards.drops.exactFor', { name: label })}
              value={row.exactQuantity}
              onChange={(event) => onExactQuantity(event.target.value)}
              className="min-h-9 w-16 rounded-[3px] border border-rs-border bg-rs-inset px-2 text-sm text-rs-text outline-none focus:border-rs-gold"
            />
          </label>
          <button
            type="button"
            onClick={onRemove}
            aria-label={t('cards.drops.remove', { name: label })}
            className="inline-flex size-9 shrink-0 items-center justify-center rounded-[3px] border border-rs-border text-rs-text hover:bg-rs-raised"
          >
            <CloseOutlinedIcon fontSize="small" aria-hidden="true" />
          </button>
        </span>
      </div>
      <div className="flex flex-col gap-1.5 md:flex-row md:items-center md:gap-3">
        <label
          title={t('cards.drops.onlyFromHint')}
          className="flex min-w-0 flex-1 items-center gap-2 text-xs text-rs-muted"
        >
          <span className="shrink-0">{t('cards.drops.onlyFrom')}</span>
          <input
            type="text"
            maxLength={600}
            placeholder={t('cards.drops.onlyFromAny')}
            aria-label={t('cards.drops.onlyFromFor', { name: label })}
            value={row.onlyFrom}
            onChange={(event) => onOnlyFrom(event.target.value)}
            className="min-h-9 min-w-0 flex-1 rounded-[3px] border border-rs-border bg-rs-inset px-2 text-sm text-rs-text outline-none focus:border-rs-gold"
          />
        </label>
        <label
          title={t('cards.drops.manualSubmissionHint')}
          className="flex min-h-9 shrink-0 items-center gap-2 text-xs text-rs-muted"
        >
          <input
            type="checkbox"
            checked={row.manualSubmission}
            onChange={(event) => onManualSubmission(event.target.checked)}
            aria-label={t('cards.drops.manualSubmissionFor', { name: label })}
            className="size-4 accent-rs-gold"
          />
          {t('cards.drops.manualSubmission')}
        </label>
      </div>
    </li>
  )
}
