import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react'

/** Liner's springs, so that things of one kind move alike everywhere. */
export const springs = {
  /** pills and other small parts of a control */
  snap: { type: 'spring', stiffness: 520, damping: 38 },
  /** dialogs, popovers, panels */
  pop: { type: 'spring', stiffness: 420, damping: 34 },
  /** rows, cards and other content settling into place */
  settle: { type: 'spring', stiffness: 320, damping: 32 },
} as const

/** The same feel for CSS transitions and the Web Animations API. */
export const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)'

export const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** beyond these many elements a rearrangement is not worth its measuring */
const FLIP_MAX = 600

/**
 * Lets the children of a container glide to their new places when a list is
 * sorted, filtered or rearranged. Call snapshot() right before the state
 * change; whatever is in view before and after then moves from the old place.
 * It animates `translate`, so it does not disturb an element's `transform`.
 */
export function useFlip(root: RefObject<HTMLElement | null>, selector: string, idOf: (el: HTMLElement) => string | undefined) {
  const before = useRef<Map<string, DOMRect> | null>(null)
  const conf = useRef({ selector, idOf })
  conf.current = { selector, idOf }

  // runs after every commit, and does nothing unless a snapshot was taken
  useLayoutEffect(() => {
    const old = before.current
    before.current = null
    if (!old || !root.current) return
    const h = window.innerHeight
    const seen = (r: DOMRect) => r.bottom > -h / 4 && r.top < h * 1.25
    for (const el of root.current.querySelectorAll<HTMLElement>(conf.current.selector)) {
      const id = conf.current.idOf(el)
      const from = id === undefined ? undefined : old.get(id)
      if (!from) continue
      const to = el.getBoundingClientRect()
      const dx = from.left - to.left
      const dy = from.top - to.top
      if ((Math.abs(dx) < 1 && Math.abs(dy) < 1) || (!seen(from) && !seen(to))) continue
      el.animate([{ translate: `${dx}px ${dy}px` }, { translate: '0 0' }], { duration: 520, easing: EASE })
    }
  })

  return useMemo(
    () => ({
      snapshot() {
        if (!root.current || reducedMotion()) return
        const els = root.current.querySelectorAll<HTMLElement>(conf.current.selector)
        if (els.length > FLIP_MAX) return
        const rects = new Map<string, DOMRect>()
        for (const el of els) {
          const id = conf.current.idOf(el)
          if (id !== undefined) rects.set(id, el.getBoundingClientRect())
        }
        before.current = rects
      },
    }),
    [root],
  )
}
