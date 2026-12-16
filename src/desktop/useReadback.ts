import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { DesktopBridge, DesktopStatus } from './types'

// The native bridge also checks revisions at write time. Close a stale dialog
// promptly so the user never approves a different diff from the one they read.
export function useReadback(
  bridge: DesktopBridge | undefined,
  busy: boolean,
  onStale: () => void,
) {
  const [latest, setLatest] = useState<{
    status: DesktopStatus | null
    at: Date
  }>()
  const generation = useRef(0)
  const invalidate = () => {
    generation.current++
  }
  const record = (status: DesktopStatus | null) =>
    setLatest({ status, at: new Date() })

  const receive = useEffectEvent((status: DesktopStatus | null) => {
    if (busy) return
    if (
      !status ||
      status.unavailable ||
      latest?.status?.revision !== status.revision
    )
      onStale()
    record(status)
  })
  const occupied = useEffectEvent(() => busy)
  useEffect(() => {
    if (!bridge) return
    let stopped = false
    let pending = false
    let last = 0
    const read = async () => {
      if (stopped || pending || occupied() || document.hidden) return
      pending = true
      const id = generation.current
      last = Date.now()
      try {
        const status = await bridge.getStatus()
        if (!stopped && id === generation.current) receive(status)
      } catch {
        if (!stopped && id === generation.current) receive(null)
      } finally {
        pending = false
      }
    }
    // A timer suspended by sleep gets a fresh wall-clock comparison on wake.
    // Skip hidden windows altogether until the user returns to the app.
    const timer = window.setInterval(() => {
      if (Date.now() - last >= 60_000 || Date.now() < last) void read()
    }, 5_000)
    window.addEventListener('focus', read)
    window.addEventListener('pageshow', read)
    document.addEventListener('visibilitychange', read)
    void read()
    return () => {
      stopped = true
      clearInterval(timer)
      window.removeEventListener('focus', read)
      window.removeEventListener('pageshow', read)
      document.removeEventListener('visibilitychange', read)
    }
  }, [bridge])
  return { status: latest?.status ?? null, at: latest?.at, record, invalidate }
}
