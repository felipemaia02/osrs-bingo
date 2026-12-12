import { useState } from 'react'

const STORAGE_KEY = 'osrs-bingo-hide-completed'

function readStored(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

/** "Hide completed" on the board (feature 118), remembered on this device; off by default. */
export function useHideCompleted(): [boolean, (hide: boolean) => void] {
  const [hide, setHide] = useState(readStored)

  function change(next: boolean) {
    setHide(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, String(next))
    } catch {
      // Storage unavailable (private mode, blocked): keep the choice for this visit only.
    }
  }

  return [hide, change]
}
