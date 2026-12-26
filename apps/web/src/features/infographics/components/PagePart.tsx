import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Badge } from '../../../components/ui/Badge'

interface PagePartProps {
  title: string
  description: string
  /** Images it has; without any, its tab stays out of the page. */
  count?: number
  /** Replaces the state shown for `count`. */
  state?: ReactNode
  action?: ReactNode
  children?: ReactNode
}

/** One section of the "End of bingo" screen, with whether it already has content (127). */
export function PagePart({
  title,
  description,
  count = 0,
  state,
  action,
  children,
}: PagePartProps) {
  const { t } = useTranslation()
  const titleId = useId()
  return (
    <section
      aria-labelledby={titleId}
      className="flex min-w-0 flex-col gap-3 rounded border border-rs-border bg-rs-surface p-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 basis-64 flex-col gap-0.5">
          <span className="flex flex-wrap items-center gap-2">
            <h2 id={titleId} className="m-0 font-display text-lg text-rs-gold-bright">
              {title}
            </h2>
            {state ?? (
              <Badge tone={count ? 'success' : 'neutral'}>
                {count ? t('endOfBingo.images', { count }) : t('endOfBingo.empty')}
              </Badge>
            )}
          </span>
          <span className="text-[13px] text-rs-muted">{description}</span>
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}
