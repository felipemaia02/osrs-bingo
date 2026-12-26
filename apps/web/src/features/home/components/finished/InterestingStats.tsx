import { useState } from 'react'
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined'
import { useTranslation } from 'react-i18next'
import { FormModal } from '../../../../components/ui/FormModal'
import { LoadingImage } from '../../../../components/ui/LoadingImage'
import { statCard } from '../../../infographics/imageUrls'
import type { TitledImage } from '../../../infographics/types'
import { ResultImage } from './ResultImage'
import { ResultPanel } from './ResultPanel'
import { useResultImages } from './imageSource'

function StatBox({
  src,
  title,
  /** Its own image shows whole; an infographic used in its place fills the box. */
  hasCard,
  onOpen,
}: {
  src: string
  title: string
  hasCard: boolean
  onOpen: () => void
}) {
  const [failed, setFailed] = useState(false)
  return (
    <li className="flex min-w-0 md:last:odd:col-span-2">
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={onOpen}
        className="flex min-h-[110px] w-full min-w-0 items-center gap-4 rounded border border-rs-border bg-rs-inset p-3.5 text-left text-rs-text hover:border-rs-gold-bright"
      >
        <span className="flex size-20 shrink-0 items-center justify-center overflow-hidden rounded border border-rs-border-strong bg-rs-canvas text-rs-gold">
          {failed ? (
            <InsightsOutlinedIcon aria-hidden="true" />
          ) : (
            <LoadingImage
              lazy
              src={src}
              alt=""
              onFail={() => setFailed(true)}
              className={
                hasCard
                  ? 'max-h-full max-w-full object-contain'
                  : 'h-full w-full object-cover object-top'
              }
            />
          )}
        </span>
        <strong className="min-w-0 break-words text-lg text-rs-gold-bright">{title}</strong>
      </button>
    </li>
  )
}

/** One box per stat the administrators added; it opens the whole image (127). */
export function InterestingStats({ eventId, stats }: { eventId: string; stats: TitledImage[] }) {
  const { t } = useTranslation()
  const { imageUrl } = useResultImages(eventId)
  const [openId, setOpenId] = useState<string | null>(null)
  const open = stats.find((stat) => stat.id === openId)
  return (
    <ResultPanel title={t('podium.tabs.stats')} description={t('podium.stats.hint')}>
      <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2">
        {stats.map((stat) => (
          <StatBox
            key={`${stat.id}:${statCard(stat).version}`}
            src={imageUrl(statCard(stat))}
            hasCard={stat.card_version !== null}
            title={stat.title}
            onOpen={() => setOpenId(stat.id)}
          />
        ))}
      </ul>
      {open && (
        <FormModal title={open.title} busy={false} size="xl" onClose={() => setOpenId(null)}>
          <ResultImage src={imageUrl(open)} alt={open.title} />
        </FormModal>
      )}
    </ResultPanel>
  )
}
