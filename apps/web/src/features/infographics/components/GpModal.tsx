import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { FIELD_CLASS } from '../../../components/ui/fieldClass'
import { FormModal } from '../../../components/ui/FormModal'
import type { RankingTeam } from '../../scoring/types'
import { infographicErrorKey } from '../errors'
import { parseGp } from '../gp'
import { useInfographicMutations } from '../hooks/useInfographics'
import type { TeamGp } from '../types'

/** Types how much GP each team made (127). An empty field takes the team off the cards. */
export function GpModal({
  eventId,
  teams,
  amounts,
  onSaved,
  onClose,
}: {
  eventId: string
  teams: RankingTeam[]
  amounts: TeamGp[]
  onSaved: () => void
  onClose: () => void
}) {
  const { t, i18n } = useTranslation()
  const { saveGp } = useInfographicMutations(eventId)
  const number = new Intl.NumberFormat(i18n.language)
  const [texts, setTexts] = useState<Record<string, string>>(() =>
    Object.fromEntries(amounts.map((row) => [row.team_id, number.format(row.amount)])),
  )
  const rows = teams.map((team) => {
    const text = (texts[team.team_id] ?? '').trim()
    const amount = text ? parseGp(text) : null
    return { team, text, amount, invalid: Boolean(text) && amount === null }
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    saveGp.mutate(
      {
        eventId,
        amounts: Object.fromEntries(rows.map(({ team, amount }) => [team.team_id, amount])),
      },
      { onSuccess: onSaved },
    )
  }
  return (
    <FormModal
      size="sm"
      title={t('endOfBingo.gpForm.title')}
      busy={saveGp.isPending}
      onClose={onClose}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <p className="m-0 text-[13px] text-rs-muted">{t('endOfBingo.gpForm.hint')}</p>
        {rows.map(({ team, amount, invalid }) => {
          const noteId = `gp-note-${team.team_id}`
          return (
            <div key={team.team_id} className="flex flex-col gap-1.5 text-sm">
              <label htmlFor={`gp-${team.team_id}`} className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="size-2.5 shrink-0 rounded-full border border-rs-border-strong"
                  style={{ backgroundColor: team.team_color ?? undefined }}
                />
                {team.team_name}
              </label>
              <input
                id={`gp-${team.team_id}`}
                autoComplete="off"
                placeholder="3.48B"
                value={texts[team.team_id] ?? ''}
                aria-invalid={invalid}
                aria-describedby={noteId}
                disabled={saveGp.isPending}
                onChange={(change) => setTexts({ ...texts, [team.team_id]: change.target.value })}
                className={FIELD_CLASS}
              />
              {/* What was understood, so "3,48B" and "3,480M" leave no doubt. */}
              <span
                id={noteId}
                className={`min-h-4 text-xs ${invalid ? 'text-rs-danger-text' : 'text-rs-muted'}`}
              >
                {invalid
                  ? t('endOfBingo.gpForm.invalid')
                  : amount !== null && `= ${number.format(amount)} gp`}
              </span>
            </div>
          )
        })}
        {saveGp.isError && (
          <p role="alert" className="m-0 text-sm text-rs-danger-text">
            {t(infographicErrorKey(saveGp.error))}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button disabled={saveGp.isPending} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={saveGp.isPending || rows.some((row) => row.invalid)}
          >
            {t(saveGp.isPending ? 'common.saving' : 'common.save')}
          </Button>
        </div>
      </form>
    </FormModal>
  )
}
