import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { engine, type FrameInfo } from './engine'
import type { LyricLine, Lyrics, Word } from './types'

/** Subscribe to the global rAF ticker; callback always sees latest closure. */
export function useFrame(cb: (f: FrameInfo) => void, active = true) {
  const ref = useRef(cb)
  ref.current = cb
  useEffect(() => {
    if (!active) return
    return engine.subscribe((f) => ref.current(f))
  }, [active])
}

export function findLineIndex(lines: LyricLine[], t: number): number {
  let lo = 0
  let hi = lines.length - 1
  let ans = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].start <= t) {
      ans = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return ans
}

export const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

export function wordProgress(w: Word, t: number) {
  if (w.end <= w.start) return t >= w.start ? 1 : 0
  if (t <= w.start) return 0
  if (t >= w.end) return 1
  return (t - w.start) / (w.end - w.start)
}

export function lineProgress(l: LyricLine, t: number) {
  return clamp01((t - l.start) / Math.max(0.01, l.end - l.start))
}

export interface LyricState {
  index: number
  /** true when between lines with a long gap (instrumental) */
  interlude: boolean
  /** current line has ended but next hasn't begun */
  gap: boolean
}

const INTERLUDE_MIN = 4.5

export function computeState(lyrics: Lyrics | undefined, t: number): LyricState {
  if (!lyrics?.lines.length) return { index: -1, interlude: false, gap: false }
  const lines = lyrics.lines
  const index = findLineIndex(lines, t)
  const cur = lines[index]
  const next = lines[index + 1]
  if (index === -1) return { index, interlude: lines[0].start > 3, gap: true }
  const gap = t > cur.end + 0.15
  const interlude = gap && (!next || next.start - cur.end > INTERLUDE_MIN) && (!!next ? next.start - t > 0.6 : false)
  return { index, interlude, gap }
}

/** React state that only changes when the active line / interlude state changes. */
export function useLyricState(lyrics: Lyrics | undefined): LyricState {
  const [st, setSt] = useState<LyricState>(() => computeState(lyrics, engine.time))
  const last = useRef(st)
  useFrame((f) => {
    const n = computeState(lyrics, f.t)
    const p = last.current
    if (n.index !== p.index || n.interlude !== p.interlude || n.gap !== p.gap) {
      last.current = n
      setSt(n)
    }
  })
  useEffect(() => {
    const n = computeState(lyrics, engine.time)
    last.current = n
    setSt(n)
  }, [lyrics])
  return st
}

/** Keep the singing line anchored even when fonts, translations or the viewport change. */
export function useLyricScroll(lines: LyricLine[], index: number, anchor: number) {
  const viewRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [y, setY] = useState(0)
  useLayoutEffect(() => {
    const view = viewRef.current
    const list = listRef.current
    const target = list?.querySelector<HTMLElement>(`[data-line="${Math.max(0, index)}"]`)
    if (!target || !list || !view) return
    // Skip the flight through unrelated lines on mount and large seeks.
    const previous = Number(list.dataset.focus)
    list.dataset.focus = String(index)
    if (!Number.isFinite(previous) || Math.abs(index - previous) > 1) {
      list.classList.add('snap')
    }
    const measure = () => {
      const top = Math.min(view.clientHeight * anchor, (view.clientHeight - target.offsetHeight) / 2)
      setY(target.offsetTop - Math.max(0, top))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(view)
    observer.observe(list)
    observer.observe(target)
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => list.classList.remove('snap'))
    })
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [index, lines, anchor])
  return { viewRef, listRef, y }
}

export function useInterval(cb: () => void, ms: number) {
  const ref = useRef(cb)
  ref.current = cb
  useEffect(() => {
    const id = setInterval(() => ref.current(), ms)
    return () => clearInterval(id)
  }, [ms])
}

export function usePrefersReducedMotion() {
  const [r, setR] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const m = matchMedia('(prefers-reduced-motion: reduce)')
    const h = () => setR(m.matches)
    m.addEventListener('change', h)
    return () => m.removeEventListener('change', h)
  }, [])
  return r
}
