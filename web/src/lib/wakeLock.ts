import { useEffect } from 'react'

/** Keeps the screen on while active, for lyrics that are read rather than touched. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | undefined
    let over = false
    const hold = async () => {
      // the browser takes it back whenever the page is hidden
      if (over || document.hidden || (lock && !lock.released)) return
      // refused, for example, when the battery is low
      const got = await navigator.wakeLock.request('screen').catch(() => undefined)
      if (over) void got?.release()
      else lock = got ?? lock
    }
    void hold()
    document.addEventListener('visibilitychange', hold)
    return () => {
      over = true
      document.removeEventListener('visibilitychange', hold)
      void lock?.release()
    }
  }, [active])
}
