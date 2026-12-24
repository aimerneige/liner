import { useEffect, useLayoutEffect, useRef } from 'react'

type Ask = () => Promise<boolean>

// what is on screen with something to lose; PageRouter asks before it goes away
const guards = new Set<Ask>()
let asking: Promise<boolean> | undefined

export const leaveGuarded = () => guards.size > 0
export const askingToLeave = () => !!asking

/** whether everything with unsaved work may be left; true at once without any */
export function confirmLeave(): Promise<boolean> {
  asking ??= (async () => {
    for (const ask of [...guards]) if (!(await ask())) return false
    return true
  })().finally(() => (asking = undefined))
  return asking
}

/** The browser's (or the desktop client's) own question before a reload or a closed tab. */
export function useUnloadWarning(active: boolean) {
  useEffect(() => {
    if (!active) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [active])
}

/**
 * While active, leaving the page in any way asks first: links, back and forward, logging out, closing the tab.
 * In layout effects, as is whatever makes it active: an edit is guarded before anything else can happen.
 */
export function useLeaveGuard(active: boolean, ask: Ask) {
  const latest = useRef(ask)
  useLayoutEffect(() => void (latest.current = ask))
  useUnloadWarning(active)
  useLayoutEffect(() => {
    if (!active) return
    const guard = () => latest.current()
    guards.add(guard)
    return () => void guards.delete(guard)
  }, [active])
}
