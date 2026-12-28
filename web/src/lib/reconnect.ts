import { useCallback, useEffect } from 'react'
import { setOnUnanswered } from '../api/client'
import { useUI } from '../store/ui'
import { useDownloads } from './downloads'
import { offerNewBuild } from './staleBuild'

const AGAIN = 10_000
/** a phone that was just woken up takes a moment to be connected */
const SETTLE = 2000

/** Asks for the server again every now and then while `lost`; returns what asks at once. */
export function useReconnect(lost: boolean) {
  const retry = useCallback(async () => {
    await useUI.getState().checkSession()
    // this page may have been kept from before an update
    if (!useUI.getState().unreachable) void offerNewBuild()
  }, [])
  useEffect(() => {
    if (!lost) return
    const again = () => void (document.hidden || retry())
    const timer = setInterval(again, AGAIN)
    window.addEventListener('online', again)
    document.addEventListener('visibilitychange', again)
    return () => {
      clearInterval(timer)
      window.removeEventListener('online', again)
      document.removeEventListener('visibilitychange', again)
    }
  }, [lost, retry])
  return retry
}

/**
 * Notices that the server is gone while Liner is open, for somebody who has
 * albums here to go on with. Nothing on the page changes by itself: it may
 * hold something unsaved.
 */
export function useLostConnection() {
  useEffect(() => {
    let checking = false
    const check = async () => {
      const { me, unreachable } = useUI.getState()
      if (checking || !me || unreachable || document.hidden || !useDownloads.getState().albums.length) return
      checking = true
      await new Promise((r) => setTimeout(r, SETTLE))
      if (useUI.getState().me) await useUI.getState().checkSession()
      checking = false
    }
    const soon = () => void check()
    setOnUnanswered(soon)
    window.addEventListener('offline', soon)
    document.addEventListener('visibilitychange', soon)
    return () => {
      setOnUnanswered(() => {})
      window.removeEventListener('offline', soon)
      document.removeEventListener('visibilitychange', soon)
    }
  }, [])
}
