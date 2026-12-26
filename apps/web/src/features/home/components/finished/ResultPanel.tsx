import { useId, type ReactNode } from 'react'

/** Title and one line above a tab's content. */
export function ResultPanel({
  title,
  description,
  children,
}: {
  title: string
  description: string
  children: ReactNode
}) {
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3">
      <div className="flex flex-col gap-0.5">
        <h3 id={titleId} className="m-0 font-display text-xl text-rs-gold-bright">
          {title}
        </h3>
        <span className="text-[13px] text-rs-muted">{description}</span>
      </div>
      {children}
    </section>
  )
}
