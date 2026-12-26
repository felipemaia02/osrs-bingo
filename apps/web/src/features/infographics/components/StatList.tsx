import ArrowDownwardOutlinedIcon from '@mui/icons-material/ArrowDownwardOutlined'
import ArrowUpwardOutlinedIcon from '@mui/icons-material/ArrowUpwardOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { adminInfographicUrl, statCard } from '../imageUrls'
import type { TitledImage } from '../types'

interface StatListProps {
  eventId: string
  images: TitledImage[]
  busy: boolean
  onReorder: (ids: string[]) => void
  onEdit: (image: TitledImage) => void
  onRemove: (image: TitledImage) => void
}

/** The interesting stats, in the order their boxes show on the page. */
export function StatList({ eventId, images, busy, onReorder, onEdit, onRemove }: StatListProps) {
  const { t } = useTranslation()
  const move = (index: number, step: 1 | -1) => {
    const ids = images.map((image) => image.id)
    ;[ids[index], ids[index + step]] = [ids[index + step], ids[index]]
    onReorder(ids)
  }
  return (
    <ol
      aria-label={t('infographics.stats.title')}
      className="m-0 flex list-none flex-col gap-2 p-0"
    >
      {images.map((image, index) => (
        <li
          key={image.id}
          className="flex flex-wrap items-center gap-2 rounded border border-rs-border bg-rs-surface p-3 text-sm"
        >
          <img
            src={adminInfographicUrl(eventId, statCard(image))}
            alt=""
            loading="lazy"
            className="size-10 shrink-0 object-contain"
          />
          <strong className="min-w-0 flex-1 basis-40 break-words">{image.title}</strong>
          <Button
            size="icon"
            disabled={busy || index === 0}
            aria-label={t('infographics.stats.up', { name: image.title })}
            onClick={() => move(index, -1)}
          >
            <ArrowUpwardOutlinedIcon fontSize="small" aria-hidden="true" />
          </Button>
          <Button
            size="icon"
            disabled={busy || index === images.length - 1}
            aria-label={t('infographics.stats.down', { name: image.title })}
            onClick={() => move(index, 1)}
          >
            <ArrowDownwardOutlinedIcon fontSize="small" aria-hidden="true" />
          </Button>
          <a
            href={adminInfographicUrl(eventId, image)}
            target="_blank"
            rel="noreferrer"
            aria-label={t('infographics.viewOf', { name: image.title })}
            className="px-2 py-1.5 text-[13px] text-rs-gold-bright underline"
          >
            {t('infographics.view')}
          </a>
          <Button
            size="sm"
            aria-label={t('infographics.stats.editOf', { name: image.title })}
            onClick={() => onEdit(image)}
          >
            {t('infographics.stats.edit')}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={t('infographics.removeOf', { name: image.title })}
            onClick={() => onRemove(image)}
          >
            {t('infographics.remove')}
          </Button>
        </li>
      ))}
    </ol>
  )
}
