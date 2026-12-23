// Which way a change of page goes, and what both pages have in common.

/**
 * Addresses with the same key are one page. On a desktop the settings'
 * sections share theirs, so that only the section itself is swapped.
 */
export const pageKeyOf = (path: string, mobile: boolean) => (!mobile && path.startsWith('/settings') ? '/settings' : path)

/** how deep a page lies below the ones in the navigation */
export function depthOf(path: string): number {
  if (/^\/album\/[^/]+\/(edit|prints)$/.test(path) || path.startsWith('/lyrics/')) return 2
  if (/^\/(album|artist)\//.test(path) || path === '/tags') return 1
  return 0
}

export type NavDirection = 'in' | 'out' | 'across'

/** `step` is 1 for a new page and going forward, -1 for going back. */
export function directionOf(from: string, to: string, step: number): NavDirection {
  const a = depthOf(from)
  const b = depthOf(to)
  if (!a && !b) return 'across'
  if (step < 0) return 'out'
  return b >= a ? 'in' : 'across'
}

const detail = /^\/(album|artist)\/([^/]+)$/

/** The parts shared between a card and its page: their transition names, and where they are. */
export function sharedParts(from: string, to: string): { name: string; selector: string }[] {
  const a = detail.exec(from)
  const b = detail.exec(to)
  // from one album or artist to another nothing is the same
  if (a && b && a[1] === b[1]) return []
  return [a, b].flatMap((m) => {
    if (!m) return []
    const id = CSS.escape(decodeURIComponent(m[2]))
    return m[1] === 'album'
      ? [
          { name: 'album-disc', selector: `[data-album="${id}"] .acard-disc` },
          { name: 'album-cover', selector: `[data-album="${id}"] .acard-cover` },
        ]
      : [{ name: 'artist-pic', selector: `[data-artist="${id}"]` }]
  })
}

function inView(el: HTMLElement) {
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.bottom > 0 && r.top < window.innerHeight
}

/** Names what is on this page; `only` limits it to what the page before had too. */
export function tagShared(from: string, to: string, only?: ReadonlySet<string>): HTMLElement[] {
  const out: HTMLElement[] = []
  for (const { name, selector } of sharedParts(from, to)) {
    if (only && !only.has(name)) continue
    const el = [...document.querySelectorAll<HTMLElement>(selector)].find(inView)
    if (!el) continue
    el.style.viewTransitionName = name
    out.push(el)
  }
  return out
}

export function untagShared(els: HTMLElement[]) {
  for (const el of els) el.style.viewTransitionName = ''
}
