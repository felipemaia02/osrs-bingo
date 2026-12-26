import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { FIELD_CLASS } from '../../../components/ui/fieldClass'
import { FormModal } from '../../../components/ui/FormModal'
import { ProgressBar } from '../../../components/ui/ProgressBar'
import { useTileUpload, type UploadState } from '../hooks/useTileUpload'
import { planFiles, shortNames, suggestTeam, type NamedTeam, type PlannedFile } from '../matching'
import type { TileInfographic } from '../types'
import { FileDrop } from './FileDrop'

interface ImportModalProps {
  eventId: string
  teams: NamedTeam[]
  /** Tile names by board position. */
  tiles: Map<number, string>
  current: TileInfographic[]
  onDone: (count: number) => void
  onClose: () => void
}

function PlannedRow({
  item,
  destination,
  replaces,
  state,
}: {
  item: PlannedFile
  destination: string
  replaces: boolean
  state: UploadState | undefined
}) {
  const { t } = useTranslation()
  const failed = item.problem || state?.status === 'failed'
  const status = item.problem
    ? t(`infographics.problems.${item.problem}`)
    : state?.status === 'failed'
      ? t(state.errorKey ?? 'common.apiError')
      : state
        ? t(`infographics.status.${state.status}`)
        : t(replaces ? 'infographics.status.replaces' : 'infographics.status.ready')
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-rs-border/40 py-1.5 last:border-b-0">
      <span className="min-w-0 break-all">
        {item.file.name}
        {!item.problem && <span className="text-rs-muted"> → {destination}</span>}
      </span>
      <span
        className={
          failed
            ? 'text-rs-danger-text'
            : state?.status === 'sent'
              ? 'text-rs-success-text'
              : 'text-rs-muted'
        }
      >
        {status}
      </span>
    </li>
  )
}

/** Many tile infographics at once: names → teams, a check of every file, then sending (126). */
export function ImportModal({ eventId, teams, tiles, current, onDone, onClose }: ImportModalProps) {
  const { t } = useTranslation()
  const upload = useTileUpload(eventId)
  const [files, setFiles] = useState<File[]>([])
  const [teamOf, setTeamOf] = useState<Record<string, string>>({})
  const names = useMemo(() => shortNames(files), [files])
  const planned = useMemo(
    () => planFiles(files, teamOf, new Set(tiles.keys())),
    [files, teamOf, tiles],
  )
  const ready = planned.filter((item) => !item.problem)
  const problems = planned.filter((item) => item.problem)
  const sent = ready.filter((item) => upload.states.get(item.file)?.status === 'sent')
  const unsent = ready.filter((item) => upload.states.get(item.file)?.status !== 'sent')
  const failed = ready.some((item) => upload.states.get(item.file)?.status === 'failed')
  const started = upload.states.size > 0
  const teamName = (id: string | null) => teams.find((team) => team.id === id)?.name ?? ''

  const pick = (picked: File[]) => {
    upload.reset()
    setFiles(picked)
    setTeamOf(
      Object.fromEntries(shortNames(picked).map((name) => [name, suggestTeam(name, teams)])),
    )
  }
  const send = async () => {
    const all = await upload.send(unsent)
    // Files with a problem stay listed, so nothing is left behind unnoticed.
    if (all && !problems.length) onDone(ready.length)
  }

  return (
    <FormModal title={t('infographics.import.title')} busy={upload.busy} onClose={onClose}>
      <div className="flex flex-col gap-4">
        <FileDrop
          multiple
          label={t('infographics.import.files')}
          hint={t('infographics.import.hint')}
          disabled={upload.busy}
          onFiles={pick}
        />
        {names.length > 0 && (
          <fieldset
            disabled={started}
            className="m-0 flex flex-col gap-2 border-0 p-0 disabled:opacity-70"
          >
            <legend className="mb-1 p-0 font-semibold text-rs-gold-bright">
              {t('infographics.import.teams')}
            </legend>
            {names.map((name) => (
              <label key={name} className="grid items-center gap-1.5 text-sm sm:grid-cols-2">
                <span className="break-all">
                  {t('infographics.import.shortName', {
                    name,
                    count: planned.filter((item) => item.shortName === name).length,
                  })}
                </span>
                <select
                  className={FIELD_CLASS}
                  value={teamOf[name] ?? ''}
                  onChange={(change) => setTeamOf({ ...teamOf, [name]: change.target.value })}
                >
                  <option value="">{t('infographics.import.chooseTeam')}</option>
                  {teams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </fieldset>
        )}
        {files.length > 0 && (
          <>
            <p role="status" className="m-0 text-sm">
              {started
                ? t('infographics.import.progress', { sent: sent.length, total: ready.length })
                : t('infographics.import.ready', { count: ready.length })}
              {problems.length > 0 && (
                <span className="text-rs-danger-text">
                  {' · '}
                  {t('infographics.import.problems', { count: problems.length })}
                </span>
              )}
            </p>
            {started && (
              <ProgressBar
                value={sent.length}
                max={ready.length}
                label={t('infographics.import.title')}
              />
            )}
            <ul
              aria-label={t('infographics.import.list')}
              className="m-0 max-h-72 list-none overflow-y-auto rounded-[3px] border border-rs-border/60 bg-rs-inset px-3 py-1 text-[13px]"
            >
              {[...problems, ...ready].map((item, index) => (
                <PlannedRow
                  key={index}
                  item={item}
                  destination={`${teamName(item.teamId)} · ${item.position}. ${tiles.get(item.position ?? 0) ?? ''}`}
                  replaces={current.some(
                    (tile) => tile.team_id === item.teamId && tile.position === item.position,
                  )}
                  state={upload.states.get(item.file)}
                />
              ))}
            </ul>
          </>
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {upload.busy ? (
            <Button onClick={upload.stop}>{t('infographics.import.stop')}</Button>
          ) : (
            <Button onClick={onClose}>{t(started ? 'common.close' : 'common.cancel')}</Button>
          )}
          <Button
            variant="primary"
            disabled={upload.busy || !unsent.length}
            onClick={() => void send()}
          >
            {upload.busy
              ? t('infographics.status.sending')
              : t(failed ? 'infographics.import.retry' : 'infographics.import.send', {
                  count: unsent.length,
                })}
          </Button>
        </div>
      </div>
    </FormModal>
  )
}
