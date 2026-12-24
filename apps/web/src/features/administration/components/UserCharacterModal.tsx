import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import { LoadingImage } from '../../../components/ui/LoadingImage'
import { userCharacterUrl } from '../../profiles/characterImage'
import type { DirectoryUser } from '../api/administrationApi'
import { useRemoveUserCharacter } from '../hooks/useAdministration'

/** A user's character image, which an admin can take down (feature 125). */
export function UserCharacterModal({
  user,
  version,
  onRemoved,
  onClose,
}: {
  user: DirectoryUser
  version: string
  onRemoved: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const remove = useRemoveUserCharacter()
  const [broken, setBroken] = useState(false)
  return (
    <FormModal
      title={t('admin.character.title', { name: user.username })}
      size="sm"
      busy={remove.isPending}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        {broken ? (
          <p className="m-0 text-rs-muted">{t('profile.character.unavailable')}</p>
        ) : (
          <span className="block h-72 rounded-[3px] bg-rs-inset p-2">
            <LoadingImage
              src={userCharacterUrl(user.id, version)}
              alt={t('admin.character.title', { name: user.username })}
              onFail={() => setBroken(true)}
              className="max-h-full max-w-full object-contain"
            />
          </span>
        )}
        <p className="m-0 text-[13px] text-rs-muted">{t('admin.character.hint')}</p>
        {remove.isError && (
          <p role="alert" className="m-0 text-sm text-rs-danger-text">
            {t('common.apiError')}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button disabled={remove.isPending} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="danger"
            disabled={remove.isPending}
            onClick={() => remove.mutate(user.id, { onSuccess: onRemoved })}
          >
            {t(remove.isPending ? 'common.saving' : 'admin.character.remove')}
          </Button>
        </div>
      </div>
    </FormModal>
  )
}
