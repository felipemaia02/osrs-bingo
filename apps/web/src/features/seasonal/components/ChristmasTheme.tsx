import { useEffect } from 'react'
import { snowflakes } from '../snowflakes'
import '../seasonal.css'

/** Attribute on <html> that seasonal.css keys off; also reaches portalled dialogs. */
export const SEASON_ATTRIBUTE = 'data-season'
export const CHRISTMAS_SEASON = 'christmas'

const FLAKES = snowflakes()

/** Falling snow over the app (feature 080 FR-002): decorative only, hidden on reduced motion. */
function Snowfall() {
  return (
    <div
      aria-hidden="true"
      data-testid="snowfall"
      className="pointer-events-none fixed inset-0 z-20 overflow-hidden motion-reduce:hidden"
    >
      {FLAKES.map((flake, index) => (
        <span
          key={index}
          className={`absolute -top-3 rounded-full bg-rs-xmas-snow opacity-70 animate-xmas-fall ${
            flake.mobile ? '' : 'hidden md:block'
          }`}
          style={{
            left: `${flake.left}%`,
            width: flake.size,
            height: flake.size,
            animationDuration: `${flake.duration}s`,
            animationDelay: `${flake.delay}s`,
          }}
        />
      ))}
    </div>
  )
}

/** Turns the Christmas look on while mounted: snow plus the board/logo decorations of
 * seasonal.css (feature 080). Rendered only when the API flag is on. */
export function ChristmasTheme() {
  useEffect(() => {
    const root = document.documentElement
    root.setAttribute(SEASON_ATTRIBUTE, CHRISTMAS_SEASON)
    return () => root.removeAttribute(SEASON_ATTRIBUTE)
  }, [])
  return <Snowfall />
}
