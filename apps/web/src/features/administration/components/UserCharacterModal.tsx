import { useRef, useState } from 'react'
import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined'
import UploadOutlinedIcon from '@mui/icons-material/UploadOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { FormModal } from '../../../components/ui/FormModal'
import { LoadingImage } from '../../../components/ui/LoadingImage'
import {
  CHARACTER_TYPES,
  characterFileError,
  userCharacterUrl,
} from '../../profiles/characterImage'
import { dropTrackerUrl } from '../../profiles/droptracker'
import { profileErrorKey } from '../../profiles/errors'
import type { DirectoryUser } from '../api/administrationApi'
import { useRemoveUserCharacter, useUploadUserCharacter } from '../hooks/useAdministration'

/** A user's character image, which an admin can upload, replace or take down (125, 129). */
export function UserCharacterModal({
  user,
  onSaved,
  onRemoved,
  onClose,
}: {
  user: DirectoryUser
  onSaved: () => void
  onRemoved: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const upload = useUploadUserCharacter()
  const remove = useRemoveUserCharacter()
  const [broken, setBroken] = useState(false)
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const version = user.character_version
  const busy = upload.isPending || remove.isPending
  const fail = (error: unknown) => setErrorKey(profileErrorKey(error))

  const pick = (image: File) => {
    const invalid = characterFileError(image)
    setErrorKey(invalid)
    if (!invalid) upload.mutate({ userId: user.id, image }, { onSuccess: onSaved, onError: fail })
  }

  return (
    <FormModal
      title={t('admin.character.title', { name: user.username })}
      size="sm"
      busy={busy}
      onClose={onClose}
    >
      <div className="flex flex-col gap-4">
        {!version || broken ? (
          <p className="m-0 rounded-[3px] border border-dashed border-rs-border bg-rs-inset p-6 text-center text-rs-muted">
            {t(version ? 'profile.character.unavailable' : 'profile.character.empty')}
          </p>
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
        <div className="flex flex-col gap-1.5 text-[13px]">
          <a
            href={dropTrackerUrl(user.rsn ?? null)}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-8 w-fit items-center gap-1.5 font-semibold text-rs-gold-bright"
          >
            <OpenInNewOutlinedIcon sx={{ fontSize: 16 }} aria-hidden="true" />
            {user.rsn
              ? t('admin.character.dropTracker', { rsn: user.rsn })
              : t('admin.character.dropTrackerHome')}
          </a>
          <span className="text-rs-muted">{t('admin.character.how')}</span>
          <span className="text-rs-muted">{t('admin.character.hint')}</span>
        </div>
        {errorKey && (
          <p role="alert" className="m-0 text-sm text-rs-danger-text">
            {t(errorKey)}
          </p>
        )}
        <input
          ref={input}
          type="file"
          accept={CHARACTER_TYPES.join(',')}
          aria-label={t('profile.character.file')}
          className="sr-only"
          tabIndex={-1}
          disabled={busy}
          onChange={(change) => {
            const image = change.target.files?.[0]
            if (image) pick(image)
            change.target.value = ''
          }}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <Button disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          {version && (
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => {
                setErrorKey(null)
                remove.mutate(user.id, { onSuccess: onRemoved, onError: fail })
              }}
            >
              {t(remove.isPending ? 'common.saving' : 'admin.character.remove')}
            </Button>
          )}
          <Button variant="primary" disabled={busy} onClick={() => input.current?.click()}>
            <UploadOutlinedIcon fontSize="small" aria-hidden="true" />
            {t(
              upload.isPending
                ? 'common.saving'
                : version
                  ? 'profile.character.replace'
                  : 'profile.character.upload',
            )}
          </Button>
        </div>
      </div>
    </FormModal>
  )
}
