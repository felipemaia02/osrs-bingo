import OpenInNewOutlinedIcon from '@mui/icons-material/OpenInNewOutlined'
import { Trans, useTranslation } from 'react-i18next'
import { dropTrackerUrl } from '../droptracker'

/** How to get the character image from DropTracker (feature 128). */
export function CharacterGuide({ rsn, open }: { rsn: string | null; open: boolean }) {
  const { t } = useTranslation()
  return (
    <details
      open={open}
      className="rounded-[3px] border border-rs-border bg-rs-inset px-4 py-3 text-sm"
    >
      <summary className="cursor-pointer font-semibold text-rs-gold-bright">
        {t('profile.character.guide.title')}
      </summary>
      <ol className="mb-0 mt-3 flex list-decimal flex-col gap-3 pl-5">
        <li>
          {t('profile.character.guide.open')}
          <a
            href={dropTrackerUrl(rsn)}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 flex min-h-11 w-fit items-center gap-2 rounded-[3px] border border-rs-gold px-3.5 font-semibold text-rs-gold-bright no-underline hover:bg-rs-surface md:min-h-10"
          >
            <OpenInNewOutlinedIcon fontSize="small" aria-hidden="true" />
            {t(`profile.character.guide.${rsn ? 'link' : 'linkHome'}`)}
          </a>
        </li>
        <li>
          <Trans i18nKey="profile.character.guide.save" components={{ b: <strong /> }} />
          <span className="mt-1 block text-[13px] text-rs-muted">
            {t('profile.character.guide.spinning')}
          </span>
        </li>
        <li>
          <Trans i18nKey="profile.character.guide.upload" components={{ b: <strong /> }} />
        </li>
      </ol>
      <p className="m-0 mt-3 border-t border-rs-border pt-3 text-[13px] text-rs-muted">
        <Trans i18nKey="profile.character.guide.missing" components={{ b: <strong /> }} />
      </p>
    </details>
  )
}
