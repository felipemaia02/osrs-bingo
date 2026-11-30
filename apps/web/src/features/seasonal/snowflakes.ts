/** Falling-snow layout (feature 080): deterministic so every render and test sees the same sky. */
export interface Snowflake {
  /** Horizontal start, % of the viewport width. */
  left: number
  /** Diameter in px. */
  size: number
  /** Seconds for one fall. */
  duration: number
  /** Negative seconds, so the sky starts already full instead of empty. */
  delay: number
  /** Shown on small screens too (080 NFR: ≤ 15 on mobile). */
  mobile: boolean
}

export const DESKTOP_FLAKES = 40
export const MOBILE_FLAKES = 15
const MIN_SIZE_PX = 3
const SIZE_STEPS = 4
const MIN_FALL_S = 9
const FALL_STEPS = 7
// Coprime strides spread the flakes evenly without random numbers.
const LEFT_STRIDE = 37
const SIZE_STRIDE = 3
const FALL_STRIDE = 5
const DELAY_STRIDE = 11

export function snowflakes(count: number = DESKTOP_FLAKES): Snowflake[] {
  return Array.from({ length: count }, (_, index) => {
    const duration = MIN_FALL_S + ((index * FALL_STRIDE) % FALL_STEPS)
    return {
      left: ((index * LEFT_STRIDE) % 100) + 0.5,
      size: MIN_SIZE_PX + ((index * SIZE_STRIDE) % SIZE_STEPS),
      duration,
      delay: -((index * DELAY_STRIDE) % duration),
      mobile: index < MOBILE_FLAKES,
    }
  })
}
