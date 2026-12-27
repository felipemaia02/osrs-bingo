import { useMemo, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import type { PlayerContribution } from '../../scoring/types'
import { infographicErrorKey } from '../errors'
import { useInfographicMutations } from '../hooks/useInfographics'
import { MAX_GP_PLAYERS, MAX_ITEMS, playerGpLine, readPlayerGp } from '../playerGp'
import type { PlayerGp } from '../types'

function Notice({
  title,
  danger,
  children,
}: {
  title: string
  danger?: boolean
  children: ReactNode
}) {
  return (
    <div
      className={`rounded-[3px] border bg-rs-inset px-3 py-2 text-[13px] ${danger ? 'border-rs-danger' : 'border-rs-border'}`}
    >
      <strong className={danger ? 'text-rs-danger-text' : 'text-rs-gold-bright'}>{title}</strong>
      <ul className="m-0 mt-1 max-h-32 list-none overflow-y-auto p-0 [overflow-wrap:anywhere]">
        {children}
      </ul>
    </div>
  )
}

/** Pastes how much GP each player made and shows what was understood before saving (130). */
export function PlayerGpModal({
  eventId,
  players,
  current,
  onSaved,
  onClose,
}: {
  eventId: string
  players: PlayerContribution[]
  current: PlayerGp[]
  onSaved: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { saveGpPlayers } = useInfographicMutations(eventId)
  const [text, setText] = useState(() => current.map(playerGpLine).join('\n'))
  const { rows, problems, header } = useMemo(() => readPlayerGp(text, players), [text, players])
  const missing = rows.filter((row) => !row.player)
  const tooMany = rows.length > MAX_GP_PLAYERS
  const busy = saveGpPlayers.isPending
  // Emptying the box takes a saved list off the page.
  const canSave =
    !problems.length && !tooMany && (rows.length > 0 || (!text.trim() && current.length > 0))
  const submit = (event: FormEvent) => {
    event.preventDefault()
    saveGpPlayers.mutate(
      {
        eventId,
        players: rows.map(({ name, amount, items, player }) => ({
          name,
          amount,
          items,
          team_id: player?.team_id ?? null,
          player_id: player?.player_id ?? null,
        })),
      },
      { onSuccess: onSaved },
    )
  }
  return (
    <FormModal title={t('endOfBingo.playerGp.title')} busy={busy} onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-3">
        <label htmlFor="player-gp" className="text-sm">
          {t('endOfBingo.playerGp.label')}
        </label>
        <p id="player-gp-hint" className="m-0 text-[13px] text-rs-muted">
          {t('endOfBingo.playerGp.hint', { max: MAX_ITEMS })}
        </p>
        <textarea
          id="player-gp"
          rows={10}
          wrap="off"
          spellCheck={false}
          value={text}
          disabled={busy}
          placeholder={'Frangud 1.2B\nFlock Cam 26 | 750M | Seers ring x2 | 4M'}
          aria-describedby="player-gp-hint"
          aria-invalid={problems.length > 0}
          onChange={(change) => setText(change.target.value)}
          className="w-full rounded-[3px] border border-rs-border bg-rs-inset px-3 py-2 font-mono text-base text-rs-text md:text-sm"
        />
        <p role="status" className="m-0 text-sm">
          {t('endOfBingo.playerGp.found', {
            found: rows.length - missing.length,
            count: rows.length,
          })}
          {header && (
            <span className="block text-[13px] text-rs-muted">
              {t('endOfBingo.playerGp.header', { text: header })}
            </span>
          )}
        </p>
        {problems.length > 0 && (
          <Notice danger title={t('endOfBingo.playerGp.problems', { count: problems.length })}>
            {problems.map((problem) => (
              <li key={problem.line}>
                {t(`endOfBingo.playerGp.${problem.kind}`, {
                  line: problem.line,
                  text: problem.text,
                  max: MAX_ITEMS,
                })}
              </li>
            ))}
          </Notice>
        )}
        {missing.length > 0 && (
          <Notice title={t('endOfBingo.playerGp.missing', { count: missing.length })}>
            {missing.map((row) => (
              <li key={row.name}>{row.name}</li>
            ))}
          </Notice>
        )}
        {(tooMany || saveGpPlayers.isError) && (
          <p role="alert" className="m-0 text-sm text-rs-danger-text">
            {tooMany
              ? t('endOfBingo.playerGp.tooMany', { max: MAX_GP_PLAYERS })
              : t(infographicErrorKey(saveGpPlayers.error))}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={busy || !canSave}>
            {t(busy ? 'common.saving' : 'common.save')}
          </Button>
        </div>
      </form>
    </FormModal>
  )
}
