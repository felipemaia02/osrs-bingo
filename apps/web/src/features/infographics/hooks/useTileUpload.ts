import { useRef, useState } from 'react'
import { uploadTileInfographic } from '../api/infographicsApi'
import { infographicErrorKey, isRateLimited } from '../errors'
import type { PlannedFile } from '../matching'
import { useRefreshInfographics } from './useInfographics'

/** The API takes 120 changes a minute per user: wait and go on, for up to a full minute. */
const RATE_LIMIT_WAIT_MS = 10_000
const RATE_LIMIT_ATTEMPTS = 8

export type UploadStatus = 'sending' | 'waiting' | 'sent' | 'failed'
export interface UploadState {
  status: UploadStatus
  errorKey?: string
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/** Sends the files one by one; one that fails doesn't stop the others (126 FR-001). */
export function useTileUpload(eventId: string) {
  const refresh = useRefreshInfographics(eventId)
  const [states, setStates] = useState<Map<File, UploadState>>(new Map())
  const [busy, setBusy] = useState(false)
  const stopped = useRef(false)

  const mark = (file: File, state: UploadState) =>
    setStates((current) => new Map(current).set(file, state))

  const sendOne = async ({ file, teamId, position }: PlannedFile): Promise<boolean> => {
    for (let attempt = 1; ; attempt += 1) {
      mark(file, { status: 'sending' })
      try {
        await uploadTileInfographic({
          eventId,
          teamId: teamId!,
          position: position!,
          image: file,
        })
        mark(file, { status: 'sent' })
        return true
      } catch (error) {
        if (!isRateLimited(error) || attempt === RATE_LIMIT_ATTEMPTS || stopped.current) {
          mark(file, { status: 'failed', errorKey: infographicErrorKey(error) })
          return false
        }
        mark(file, { status: 'waiting' })
        await pause(RATE_LIMIT_WAIT_MS)
      }
    }
  }

  /** Resolves to whether every file was sent. */
  const send = async (files: PlannedFile[]): Promise<boolean> => {
    stopped.current = false
    setBusy(true)
    let sent = 0
    for (const item of files) {
      if (stopped.current) break
      if (await sendOne(item)) sent += 1
    }
    await refresh()
    setBusy(false)
    return sent === files.length
  }

  return {
    states,
    busy,
    send,
    /** The file being sent finishes; the rest stay unsent. */
    stop: () => {
      stopped.current = true
    },
    reset: () => setStates(new Map()),
  }
}
