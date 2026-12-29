import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { engine, type FrameInfo } from './engine'
import { observeLyricFit } from './fit'
import { clamp01, findLineIndex } from './lines'
import type { Settings } from './store'
import type { LyricLine, Lyrics } from './types'

export { clamp01, findLineIndex, wordProgress } from './lines'

/** Subscribe to the global rAF ticker; callback always sees latest closure. */
export function useFrame(cb: (f: FrameInfo) => void, active = true) {
  const ref = useRef(cb)
  ref.current = cb
  useEffect(() => {
    if (!active) return
    return engine.subscribe((f) => ref.current(f))
  }, [active])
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
export function useLyricScroll(lines: LyricLine[], index: number, anchor: number, settings: Settings) {
  const { font, translationFont, fontScale, weight, pangu, showRoman, showTranslation } = settings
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
    // The faded edges are for context, never for the active translation.
    const stopFitting = observeLyricFit(target, 0.76, view, measure)
    const observer = new ResizeObserver(measure)
    observer.observe(list)
    observer.observe(target)
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => list.classList.remove('snap'))
    })
    return () => {
      observer.disconnect()
      stopFitting()
      cancelAnimationFrame(frame)
    }
  }, [index, lines, anchor, font, translationFont, fontScale, weight, pangu, showRoman, showTranslation])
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
