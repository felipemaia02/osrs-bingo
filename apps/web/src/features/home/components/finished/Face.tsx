import { useState } from 'react'
import { useResultImages } from './imageSource'

/** The player's character, or "?" when they have none or it can't load. */
export function Face({
  eventId,
  playerId,
  version,
  className,
}: {
  eventId: string
  playerId: string | null
  version: string | null
  className: string
}) {
  const { characterUrl } = useResultImages(eventId)
  const [failed, setFailed] = useState(false)
  if (!playerId || !version || failed)
    return (
      <span
        aria-hidden="true"
        className={`flex shrink-0 items-center justify-center rounded-[3px] border border-dashed border-rs-border text-rs-muted ${className}`}
      >
        ?
      </span>
    )
  return (
    <img
      src={characterUrl(playerId, version)}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
      className={`shrink-0 object-contain object-bottom ${className}`}
    />
  )
}
