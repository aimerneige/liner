import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type ScanArchiveJob, type ScanArchiveStatus } from '../api/client'

/** What the server keeps of the Cover Art Archive, asked again every few seconds while a job runs.
 * `onEnd` is told when a job seen running ends. */
export function useScanArchive(enabled: boolean, onEnd?: (job: ScanArchiveJob) => void) {
  const [status, setStatus] = useState<ScanArchiveStatus>()
  const ended = useRef(onEnd)
  useEffect(() => {
    ended.current = onEnd
  })
  const refresh = useCallback(async () => {
    try {
      setStatus(await api.scanArchive())
    } catch {
      // shown again at the next try; the buttons say what fails when used
    }
  }, [])
  useEffect(() => {
    if (enabled) void refresh()
  }, [enabled, refresh])

  const running = enabled && !!status?.job?.running
  const job = status?.job
  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => void refresh(), 2000)
    return () => window.clearInterval(id)
  }, [running, refresh])
  const seen = useRef(false)
  useEffect(() => {
    if (running) seen.current = true
    else if (seen.current && job) {
      seen.current = false
      ended.current?.(job)
    }
  }, [running, job])

  /** a job just started or stopped, as the server answered */
  const setJob = useCallback(
    (j: ScanArchiveJob | null) => setStatus((s) => ({ kept: s?.kept ?? { releases: 0, scans: 0, bytes: 0 }, job: j })),
    [],
  )
  return { status, refresh, setJob }
}

export function formatBytes(b: number) {
  if (b >= 1 << 30) return `${(b / (1 << 30)).toFixed(1)} GB`
  if (b >= 1 << 20) return `${(b / (1 << 20)).toFixed(1)} MB`
  return `${Math.max(1, Math.round(b / 1024))} KB`
}
