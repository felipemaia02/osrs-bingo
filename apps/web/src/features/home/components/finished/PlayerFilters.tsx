import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { SegmentedControl } from '../../../../components/ui/SegmentedControl'
import { FIELD_CLASS } from '../../../../components/ui/fieldClass'
import { PROGRESSION_TIERS } from '../../../profiles/tier'
import { TeamOption } from './TeamIcon'
import { ALL, type PlayerFilter } from './playerFilter'

/** Team, player type and name, above a table of players (127, 132). */
export function PlayerFilters({
  teams,
  hasTiers = true,
  filter,
  count,
  onChange,
}: {
  /** Not shown when empty. */
  teams: { value: string; label: string }[]
  hasTiers?: boolean
  filter: PlayerFilter
  /** Players found. */
  count: number
  onChange: (filter: PlayerFilter) => void
}) {
  const { t } = useTranslation()
  const searchId = useId()
  return (
    <div className="flex flex-col gap-2.5 rounded border border-rs-border bg-rs-inset p-3">
      {teams.length > 0 && (
        <SegmentedControl<string>
          label={t('podium.tile.team')}
          variant="chip"
          value={filter.team}
          onChange={(team) => onChange({ ...filter, team })}
          options={[
            { value: ALL, label: t('podium.contributors.allTeams') },
            ...teams.map(({ value, label }) => ({ value, label: <TeamOption teamName={label} /> })),
          ]}
        />
      )}
      {hasTiers && (
        <SegmentedControl<PlayerFilter['tier']>
          label={t('podium.contributors.type')}
          variant="chip"
          value={filter.tier}
          onChange={(tier) => onChange({ ...filter, tier })}
          options={[
            { value: ALL, label: t('podium.contributors.allTypes') },
            ...PROGRESSION_TIERS.map((value) => ({ value, label: t(`tier.${value}`) })),
          ]}
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor={searchId} className="sr-only">
          {t('podium.contributors.search')}
        </label>
        <input
          id={searchId}
          type="search"
          value={filter.search}
          placeholder={t('podium.contributors.search')}
          onChange={(change) => onChange({ ...filter, search: change.target.value })}
          className={`${FIELD_CLASS} w-full md:w-60`}
        />
        <span role="status" className="text-[13px] text-rs-muted md:ml-auto">
          {t('podium.contributors.count', { count })}
        </span>
      </div>
    </div>
  )
}
