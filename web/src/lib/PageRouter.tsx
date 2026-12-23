import { startTransition, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Router, UNSAFE_createBrowserHistory as createBrowserHistory, type Navigator, type To } from 'react-router'
import { askingToLeave, confirmLeave, leaveGuarded } from './leaveGuard'
import { isMobile } from './mobile'
import { directionOf, pageKeyOf, tagShared, untagShared } from './pageTransition'
import { reducedMotion } from './motion'

type History = ReturnType<typeof createBrowserHistory>
const snapshotOf = (h: History) => ({ action: h.action, location: h.location, idx: (window.history.state?.idx as number | undefined) ?? 0 })

const supported = typeof document !== 'undefined' && 'startViewTransition' in document
// pages only fade in by themselves where the browser cannot do it
if (supported) document.documentElement.classList.add('has-vt')

/**
 * React Router's BrowserRouter, with each change of page run as a view
 * transition: the old page gives way to the new one, and a cover that is on
 * both flies from its old place to the new (pageTransition.ts). Going back
 * does the same the other way round. A page with unsaved work (leaveGuard.ts)
 * is only left once the user agrees.
 */
export function PageRouter({ children }: { children: ReactNode }) {
  const ref = useRef<History>(null)
  const history = (ref.current ??= createBrowserHistory({ window, v5Compat: true }))
  const [state, setState] = useState(() => snapshotOf(history))
  const shown = useRef(state)
  const updating = useRef(false)
  const running = useRef<ViewTransition | null>(null)
  // going back or forward has already happened when the router hears of it:
  // it is undone, and done again if the user agrees to leave
  const undoing = useRef<(() => void) | null>(null)
  const agreed = useRef(false)

  const [navigator] = useState((): Navigator => {
    const pathOf = (to: To) => new URL(history.createHref(to), window.location.origin).pathname
    const guarded = (to: To, go: () => void) => {
      if (!leaveGuarded() || pathOf(to) === pathOf(shown.current.location)) return go()
      if (!askingToLeave()) void confirmLeave().then((ok) => ok && go())
    }
    return {
      createHref: history.createHref,
      encodeLocation: history.encodeLocation,
      go: history.go,
      push: (to, state) => guarded(to, () => history.push(to, state)),
      replace: (to, state) => guarded(to, () => history.replace(to, state)),
    }
  })

  useLayoutEffect(() => {
    const show = (next: typeof state) => {
      shown.current = next
      setState(next)
    }
    return history.listen(() => {
      const next = snapshotOf(history)
      const from = shown.current
      if (next.action === 'POP') {
        if (undoing.current) {
          undoing.current()
          undoing.current = null
          return
        }
        const step = next.idx - from.idx
        if (agreed.current) agreed.current = false
        else if (step && leaveGuarded() && next.location.pathname !== from.location.pathname) {
          const undone = new Promise<void>((ok) => (undoing.current = ok))
          history.go(-step)
          if (!askingToLeave())
            void Promise.all([confirmLeave(), undone]).then(([ok]) => {
              if (!ok) return
              agreed.current = true
              history.go(step)
            })
          return
        }
      }
      const mobile = isMobile()
      const samePage = pageKeyOf(next.location.pathname, mobile) === pageKeyOf(from.location.pathname, mobile)
      // a redirect while the page is being swapped belongs to that swap
      if (updating.current) return show(next)
      if (samePage || !supported || reducedMotion() || document.querySelector('.np')) {
        startTransition(() => show(next))
        return
      }
      const root = document.documentElement
      const paths = [from.location.pathname, next.location.pathname] as const
      let shared = tagShared(...paths)
      const names = new Set(shared.map((el) => el.style.viewTransitionName))
      root.dataset.nav = directionOf(...paths, next.action === 'POP' ? Math.sign(next.idx - from.idx) : 1)
      const vt = document.startViewTransition(() => {
        untagShared(shared)
        updating.current = true
        try {
          // the latest address, should another change have come in between
          flushSync(() => show(snapshotOf(history)))
        } finally {
          updating.current = false
        }
        shared = tagShared(...paths, names)
      })
      running.current = vt
      const done = () => {
        untagShared(shared)
        if (running.current !== vt) return
        running.current = null
        delete root.dataset.nav
      }
      // one cut short by the next is no error
      vt.ready.catch(() => {})
      vt.updateCallbackDone.catch(() => {})
      vt.finished.then(done, done)
    })
  }, [history])

  return (
    <Router location={state.location} navigationType={state.action} navigator={navigator}>
      {children}
    </Router>
  )
}
