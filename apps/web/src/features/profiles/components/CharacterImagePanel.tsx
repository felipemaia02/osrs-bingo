import { useRef, useState } from 'react'
import PersonOutlinedIcon from '@mui/icons-material/PersonOutlined'
import UploadOutlinedIcon from '@mui/icons-material/UploadOutlined'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/Button'
import { LoadingImage } from '../../../components/ui/LoadingImage'
import { Panel } from '../../../components/ui/Panel'
import { CHARACTER_TYPES, characterFileError, ownCharacterUrl } from '../characterImage'
import { profileErrorKey } from '../errors'
import { useRemoveCharacter, useUploadCharacter } from '../hooks/useProfile'
import { CharacterGuide } from './CharacterGuide'

/** The player's character image, shown on the podium when they're a captain (feature 125). */
export function CharacterImagePanel({
  version,
  rsn,
}: {
  version: string | null
  /** The main account's name, to open its DropTracker page. */
  rsn: string | null
}) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const upload = useUploadCharacter()
  const remove = useRemoveCharacter()
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const [doneKey, setDoneKey] = useState<string | null>(null)
  const [brokenVersion, setBrokenVersion] = useState<string | null>(null)
  const busy = upload.isPending || remove.isPending

  const start = () => {
    setErrorKey(null)
    setDoneKey(null)
  }
  const fail = (error: unknown) => setErrorKey(profileErrorKey(error))
  const pick = (file: File) => {
    start()
    const invalid = characterFileError(file)
    if (invalid) return setErrorKey(invalid)
    upload.mutate(file, {
      onSuccess: () => setDoneKey('profile.character.saved'),
      onError: fail,
    })
  }

  return (
    <Panel
      as="section"
      aria-labelledby="profile-character-title"
      className="flex flex-col gap-4 !border-rs-gold p-4 md:gap-5 md:p-5"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center md:gap-5">
        {version && version !== brokenVersion ? (
          <span className="block h-60 shrink-0 overflow-hidden rounded-[3px] bg-rs-inset p-2 sm:w-48">
            <LoadingImage
              src={ownCharacterUrl(version)}
              alt={t('profile.character.preview')}
              onFail={() => setBrokenVersion(version)}
              className="max-h-full max-w-full object-contain"
            />
          </span>
        ) : (
          <div className="flex shrink-0 flex-col items-center justify-center gap-1 rounded-[3px] border border-dashed border-rs-gold bg-rs-inset px-3 py-5 text-center text-[13px] text-rs-muted sm:h-44 sm:w-48">
            <PersonOutlinedIcon className="!text-[56px] text-rs-gold" aria-hidden="true" />
            {t(version ? 'profile.character.unavailable' : 'profile.character.empty')}
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-col gap-0.5">
            <h2
              id="profile-character-title"
              className="m-0 font-display text-xl font-bold text-rs-gold-bright"
            >
              {t('profile.character.title')}
            </h2>
            <span className="text-[13px] text-rs-muted">{t('profile.character.description')}</span>
          </div>
          <span className="text-xs text-rs-muted">{t('profile.character.hint')}</span>
          <div className="flex flex-wrap gap-2">
            <input
              ref={input}
              type="file"
              accept={CHARACTER_TYPES.join(',')}
              aria-label={t('profile.character.file')}
              className="sr-only"
              tabIndex={-1}
              onChange={(change) => {
                const file = change.target.files?.[0]
                if (file) pick(file)
                change.target.value = ''
              }}
            />
            <Button
              variant={version ? 'default' : 'primary'}
              disabled={busy}
              className="max-md:w-full"
              onClick={() => input.current?.click()}
            >
              <UploadOutlinedIcon fontSize="small" aria-hidden="true" />
              {t(
                upload.isPending
                  ? 'common.saving'
                  : version
                    ? 'profile.character.replace'
                    : 'profile.character.upload',
              )}
            </Button>
            {version && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={() => {
                  start()
                  remove.mutate(undefined, {
                    onSuccess: () => setDoneKey('profile.character.removed'),
                    onError: fail,
                  })
                }}
              >
                {t('profile.character.remove')}
              </Button>
            )}
          </div>
          {doneKey && (
            <p role="status" className="m-0 text-[13px] text-rs-success-text">
              {t(doneKey)}
            </p>
          )}
          {errorKey && (
            <p role="alert" className="m-0 text-[13px] text-rs-danger-text">
              {t(errorKey)}
            </p>
          )}
        </div>
      </div>
      <CharacterGuide rsn={rsn} open={!version} />
    </Panel>
  )
}
