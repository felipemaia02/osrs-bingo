import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SegmentedControl } from '../../../../components/ui/SegmentedControl'
import type { FixedImage } from '../../../infographics/types'
import { ResultImage } from './ResultImage'
import { ResultPanel } from './ResultPanel'
import { useResultImages } from './imageSource'

type View = 'team' | 'individual'

/** Driest tiles and driest players; the choice only shows when both were sent (127). */
export function DriestMoments({
  eventId,
  team,
  individual,
}: {
  eventId: string
  team: FixedImage | undefined
  individual: FixedImage | undefined
}) {
  const { t } = useTranslation()
  const { imageUrl } = useResultImages(eventId)
  const [chosen, setChosen] = useState<View>('team')
  const view: View = team && individual ? chosen : team ? 'team' : 'individual'
  const image = view === 'team' ? team : individual
  if (!image) return null
  return (
    <ResultPanel title={t('podium.tabs.driest')} description={t(`podium.driest.${view}Hint`)}>
      {team && individual && (
        <SegmentedControl<View>
          label={t('podium.tabs.driest')}
          variant="chip"
          value={view}
          onChange={setChosen}
          options={[
            { value: 'team', label: t('podium.driest.team') },
            { value: 'individual', label: t('podium.driest.individual') },
          ]}
        />
      )}
      <ResultImage
        key={image.id}
        src={imageUrl(image)}
        alt={`${t('podium.tabs.driest')}: ${t(`podium.driest.${view}`)}`}
      />
    </ResultPanel>
  )
}
