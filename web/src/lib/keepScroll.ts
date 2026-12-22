import { useLayoutEffect } from 'react'

/** where each page was scrolled to when it was left */
const places = new Map<string, number>()

/**
 * Comes back to where the page was left. The list has to be there on the
 * first render, or there is nothing to scroll.
 */
export function useKeepScroll(key: string) {
  useLayoutEffect(() => {
    const el = document.getElementById('main-scroll')
    const top = places.get(key)
    if (el && top) el.scrollTo({ top, behavior: 'instant' })
    return () => {
      if (el) places.set(key, el.scrollTop)
    }
  }, [key])
}
