import { useTranslation } from 'react-i18next'
import { FormModal } from '../../../components/ui/FormModal'
import { useIsDesktop } from '../../../hooks/useIsDesktop'
import { useSubmissionTime } from '../../submissions/hooks/useSubmissionTime'
import { useTeamActivitySummary } from '../hooks/useTileActivity'
import type { ActivitySummarySource, MemberActivity, TeamActivitySummary } from '../types'

const PROGRESS_DECIMALS = 2

function useWorkedTileLabel() {
  const { t, i18n } = useTranslation()
  const number = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: PROGRESS_DECIMALS })
  return (tile: MemberActivity['tiles'][number]) =>
    `${tile.name} · ${t('activity.team.progress', {
      progress: number.format(tile.progress),
      requirement: number.format(tile.requirement),
    })}`
}

function SummaryLine({ summary }: { summary: TeamActivitySummary }) {
  const { t } = useTranslation()
  const working = summary.members.filter((member) => member.tiles.length > 0)
  const tiles = new Set(working.flatMap((member) => member.tiles.map((tile) => tile.position)))
  return (
    <p className="m-0 text-sm text-rs-muted">
      {working.length
        ? t('activity.team.summary', {
            working: working.length,
            members: summary.members.length,
            count: tiles.size,
          })
        : t('activity.team.empty')}
    </p>
  )
}

function MemberTiles({ member }: { member: MemberActivity }) {
  const { t } = useTranslation()
  const label = useWorkedTileLabel()
  if (!member.tiles.length) {
    return <span className="text-rs-muted">{t('activity.team.idle')}</span>
  }
  return (
    <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
      {member.tiles.map((tile) => (
        <li key={tile.position}>{label(tile)}</li>
      ))}
    </ul>
  )
}

function MemberTable({ members }: { members: MemberActivity[] }) {
  const { t } = useTranslation()
  const time = useSubmissionTime()
  return (
    <table className="w-full border-collapse text-left text-[13px]">
      <thead>
        <tr className="text-xs text-rs-muted">
          <th className="py-1 pr-3 font-semibold">{t('activity.team.player')}</th>
          <th className="py-1 pr-3 font-semibold">{t('activity.team.workingOn')}</th>
          <th className="py-1 font-semibold">{t('activity.team.since')}</th>
        </tr>
      </thead>
      <tbody>
        {members.map((member) => (
          <tr key={member.player_id} className="border-t border-rs-border/40 align-top">
            <th scope="row" className="py-1.5 pr-3 font-semibold">
              {member.name}
            </th>
            <td className="py-1.5 pr-3">
              <MemberTiles member={member} />
            </td>
            <td className="whitespace-nowrap py-1.5 text-rs-muted">
              {member.since ? time.ago(member.since) : '—'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function MemberCards({ members }: { members: MemberActivity[] }) {
  const time = useSubmissionTime()
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0 text-[13px]">
      {members.map((member) => (
        <li
          key={member.player_id}
          className="flex flex-col gap-1 rounded-[3px] border border-rs-border/60 bg-rs-inset px-3 py-2"
        >
          <span className="flex justify-between gap-2">
            <strong>{member.name}</strong>
            {member.since && (
              <span className="text-xs text-rs-muted">{time.ago(member.since)}</span>
            )}
          </span>
          <MemberTiles member={member} />
        </li>
      ))}
    </ul>
  )
}

/** Who on the team works on which tile, so captains and admins can reach out (feature 122). */
export function TeamActivityModal({
  source,
  teamName,
  onClose,
}: {
  source: ActivitySummarySource
  teamName: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const isDesktop = useIsDesktop()
  const summary = useTeamActivitySummary(source)
  return (
    <FormModal
      title={t('activity.team.title', { team: summary.data?.team_name ?? teamName })}
      busy={false}
      onClose={onClose}
    >
      {summary.isLoading ? (
        <p role="status" className="m-0 text-rs-muted">
          {t('common.loading')}
        </p>
      ) : summary.isError || !summary.data ? (
        <p role="alert" className="m-0">
          {t('common.apiError')}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          <SummaryLine summary={summary.data} />
          {isDesktop ? (
            <MemberTable members={summary.data.members} />
          ) : (
            <MemberCards members={summary.data.members} />
          )}
        </div>
      )}
    </FormModal>
  )
}
