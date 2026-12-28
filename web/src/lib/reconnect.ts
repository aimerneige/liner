import { useCallback, useEffect } from 'react'
import { useUI } from '../store/ui'
import { offerNewBuild } from './staleBuild'

const AGAIN = 10_000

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
