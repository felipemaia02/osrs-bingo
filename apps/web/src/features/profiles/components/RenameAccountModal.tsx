import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import { FIELD_CLASS } from '../../../components/ui/fieldClass'
import { profileErrorKey } from '../errors'
import { useRenameAccount } from '../hooks/useProfile'
import { RSN_MAX_LENGTH, type LinkedAccount } from '../types'

/** "I changed my name": the account takes its new RSN, also on WOM and event registrations
 * (feature 115). */
export function RenameAccountModal({
  account,
  onRenamed,
  onClose,
}: {
  account: LinkedAccount
  onRenamed: (rsn: string) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const rename = useRenameAccount()
  const [rsn, setRsn] = useState('')

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const cleaned = rsn.trim()
    if (!cleaned) return
    rename.mutate({ accountId: account.id, rsn: cleaned }, { onSuccess: () => onRenamed(cleaned) })
  }

  return (
    <FormModal
      title={t('profile.rename.title', { rsn: account.rsn })}
      busy={rename.isPending}
      size="sm"
      onClose={onClose}
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5 text-sm">
          <label htmlFor="profile-rename-rsn" className="font-semibold">
            {t('profile.rename.rsn')}
          </label>
          <input
            id="profile-rename-rsn"
            autoFocus
            value={rsn}
            maxLength={RSN_MAX_LENGTH}
            onChange={(event) => setRsn(event.target.value)}
            aria-describedby="profile-rename-hint"
            className={FIELD_CLASS}
          />
          <span id="profile-rename-hint" className="text-[13px] text-rs-muted">
            {t('profile.rename.hint')}
          </span>
        </div>
        {rename.isError && (
          <p role="alert" className="m-0 text-sm text-rs-danger-text">
            {t(profileErrorKey(rename.error))}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose} disabled={rename.isPending}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="primary" disabled={rename.isPending || !rsn.trim()}>
            {t(rename.isPending ? 'profile.add.checking' : 'profile.rename.submit')}
          </Button>
        </div>
      </form>
    </FormModal>
  )
}
