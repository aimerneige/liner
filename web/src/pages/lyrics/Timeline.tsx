import { useEffect, useRef } from 'react'
import { engine } from '../../audio/engine'
import { lineEnd, moveLine, setLineEnd, setLineStart, setWordStart, type TimedLine } from '../../lyrics/timing'
import { PEAKS } from '../../lyrics/waveform'

const RULER = 18
const WAVE = 84
const LANE = 24
const WORDS = 26
const HEIGHT = RULER + WAVE + LANE * 2 + WORDS
/** where the playhead stays while the song plays */
const HEAD = 0.35
export const ZOOMS = [20, 40, 80, 140, 240, 400]

interface Props {
  lines: readonly TimedLine[]
  sel: number
  /** the word to be tapped next; -1 when tapping lines */
  word: number
  peaks?: Float32Array
  duration: number
  /** pixels per second */
  zoom: number
  label: string
  /** the song's position in seconds */
  now: () => number
  onZoom: (step: 1 | -1) => void
  onSeek: (t: number) => void
  onSelect: (i: number, word?: number) => void
  /** changes with the same key are one step to undo */
  onChange: (lines: TimedLine[], key: string) => void
}

interface Block { i: number; from: number; to: number; row: 0 | 1 }
type Hit =
  | { kind: 'line'; i: number; part: 'start' | 'end' | 'body' }
  | { kind: 'word'; k: number; part: 'start' | 'end' | 'body' }

/** the lines as blocks; one that begins before another ends goes in the second row */
function blocksOf(lines: readonly TimedLine[]): Block[] {
  const out: Block[] = []
  lines.forEach((l, i) => l.start !== undefined && out.push({ i, from: l.start, to: lineEnd(lines, i)!, row: 0 }))
  out.sort((a, b) => a.from - b.from)
  let free = 0
  for (const b of out) {
    b.row = b.from < free - 0.01 ? 1 : 0
    if (!b.row) free = b.to
  }
  return out
}

let drags = 0

/** The song's waveform with the lyric's lines, and the words of the selected one, to drag into place. */
export function Timeline(props: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const p = useRef(props)
  const blocks = useRef<Block[]>([])
  // seconds at the left edge
  const left = useRef(0)
  // scrolled by hand while playing: do not follow for a while
  const free = useRef(0)
  const dirty = useRef(true)
  if (p.current.lines !== props.lines || !blocks.current.length) blocks.current = blocksOf(props.lines)
  p.current = props
  dirty.current = true

  // a line selected elsewhere comes into view; not one being dragged here
  const dragging = useRef(false)
  const { sel, zoom } = props
  useEffect(() => {
    const width = canvas.current?.clientWidth ?? 0
    const { lines, now } = p.current
    if (!width || dragging.current || !engine.audio.paused) return
    const t = lines[sel]?.start ?? now()
    if (t < left.current || t > left.current + (width / zoom) * 0.85) left.current = Math.max(0, t - (width / zoom) * HEAD)
    dirty.current = true
  }, [sel, zoom])

  useEffect(() => {
    const el = canvas.current!
    const g = el.getContext('2d')!
    let colors: Record<'text' | 'faint' | 'line' | 'accent' | 'bg', string> | undefined
    let checked = 0
    let shown = ''
    let width = 0

    const draw = (now: number) => {
      const { lines, sel, word, peaks, duration, zoom, now: position } = p.current
      const t = position()
      if (!width) return
      const span = width / zoom
      if (!engine.audio.paused && t > 0 && now > free.current && !dragging.current) left.current = Math.max(0, t - span * HEAD)
      left.current = Math.min(left.current, Math.max(0, duration - span * 0.5))
      if (now - checked > 500) {
        checked = now
        const css = getComputedStyle(el)
        const read = (name: string) => css.getPropertyValue(name).trim()
        const next = { text: read('--text'), faint: read('--text-3'), line: read('--line'), accent: read('--accent'), bg: read('--bg') }
        if (JSON.stringify(next) !== JSON.stringify(colors)) dirty.current = true
        colors = next
      }
      const state = `${left.current.toFixed(4)} ${t.toFixed(3)}`
      if (!colors || (!dirty.current && state === shown)) return
      dirty.current = false
      shown = state
      const x = (s: number) => (s - left.current) * zoom
      const dpr = el.width / width
      g.setTransform(dpr, 0, 0, dpr, 0, 0)
      g.clearRect(0, 0, width, HEIGHT)
      g.font = `600 12px ${getComputedStyle(el).fontFamily}`
      g.textBaseline = 'middle'

      // seconds
      const step = [1, 2, 5, 10, 30].find((s) => s * zoom >= 56) ?? 60
      g.fillStyle = colors.faint
      for (let s = Math.floor(left.current / step) * step; s < left.current + span && s <= duration; s += step) {
        g.fillRect(x(s), RULER - 5, 1, 5)
        g.fillText(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, x(s) + 4, RULER / 2)
      }

      // the selected line's part of the wave stands out
      const own = blocks.current.find((b) => b.i === sel)
      const mid = RULER + WAVE / 2
      if (own) {
        g.globalAlpha = 0.14
        g.fillStyle = colors.accent
        g.fillRect(x(own.from), RULER, (own.to - own.from) * zoom, HEIGHT - RULER)
        g.globalAlpha = 1
      }
      if (peaks) {
        for (let px = 0; px < width; px++) {
          const from = Math.floor((left.current + px / zoom) * PEAKS)
          const to = Math.max(from + 1, Math.floor((left.current + (px + 1) / zoom) * PEAKS))
          let v = 0
          for (let i = from; i < to && i < peaks.length; i++) if (peaks[i] > v) v = peaks[i]
          const h = Math.max(1, v * (WAVE - 8))
          const s = left.current + px / zoom
          g.fillStyle = own && s >= own.from && s < own.to ? colors.accent : colors.faint
          g.fillRect(px, mid - h / 2, 1, h)
        }
      } else {
        g.fillStyle = colors.line
        g.fillRect(0, mid, width, 1)
      }

      const box = (a: number, b: number, y: number, h: number, text: string, on: boolean) => {
        const w = Math.max(2, b - a - 1)
        if (b < 0 || a > width) return
        g.save()
        g.beginPath()
        g.roundRect(a, y, w, h, Math.min(5, w / 2))
        g.clip()
        g.fillStyle = on ? colors!.accent : colors!.faint
        g.globalAlpha = on ? 0.6 : 0.28
        g.fillRect(a, y, w, h)
        g.globalAlpha = 1
        g.fillStyle = colors!.text
        // a long line's text stays in view
        if (w > 12) g.fillText(text, Math.max(a, 0) + 6, y + h / 2 + 0.5)
        g.restore()
      }
      const lane = RULER + WAVE
      for (const b of blocks.current) box(x(b.from), x(b.to), lane + b.row * LANE + 1, LANE - 3, lines[b.i].text, b.i === sel)
      lines[sel]?.words?.forEach((w, k) => box(x(w.start), x(w.end), lane + LANE * 2 + 2, WORDS - 4, w.text.trim(), k === word))

      g.fillStyle = colors.text
      g.fillRect(Math.round(x(t)) - 1, 0, 2, HEIGHT)
    }

    const size = new ResizeObserver(() => {
      width = el.clientWidth
      el.width = Math.round(width * devicePixelRatio)
      el.height = Math.round(HEIGHT * devicePixelRatio)
      dirty.current = true
    })
    size.observe(el)
    const stop = engine.subscribe((f) => draw(f.now))
    // React's own wheel listener could not keep the page from scrolling
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        if (e.deltaY) p.current.onZoom(e.deltaY < 0 ? 1 : -1)
        return
      }
      const d = e.deltaX || (e.shiftKey ? e.deltaY : 0)
      if (!d) return
      e.preventDefault()
      left.current = Math.max(0, left.current + d / p.current.zoom)
      free.current = performance.now() + 3000
      dirty.current = true
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      size.disconnect()
      stop()
      el.removeEventListener('wheel', onWheel)
    }
  }, [])

  const hit = (px: number, y: number, touch: boolean): Hit | undefined => {
    const { lines, sel, zoom } = p.current
    const t = left.current + px / zoom
    const lane = RULER + WAVE
    const reach = (from: number, to: number) => Math.min(touch ? 12 : 6, ((to - from) * zoom) / 3) / zoom
    const part = (from: number, to: number) => {
      const r = reach(from, to)
      return t < from + r ? 'start' : t > to - r ? 'end' : 'body'
    }
    if (y >= lane + LANE * 2) {
      const words = lines[sel]?.words ?? []
      const k = words.findIndex((w) => t >= w.start && t < w.end)
      return k < 0 ? undefined : { kind: 'word', k, part: part(words[k].start, words[k].end) }
    }
    if (y < lane) return undefined
    const row = y < lane + LANE ? 0 : 1
    // where blocks of the second row overlap, the later one is on top
    const b = blocks.current.findLast((b) => b.row === row && t >= b.from && t < b.to)
    return b && { kind: 'line', i: b.i, part: part(b.from, b.to) }
  }

  const drag = useRef<{ x: number; at: number; left: number; hit?: Hit; lines: readonly TimedLine[]; sel: number; key: string; moved: boolean }>(undefined)
  const place = (e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect()
    return [e.clientX - r.left, e.clientY - r.top] as const
  }

  const onDown = (e: React.PointerEvent) => {
    if (e.button) return
    const [x, y] = place(e)
    const h = hit(x, y, e.pointerType === 'touch')
    e.currentTarget.setPointerCapture(e.pointerId)
    dragging.current = true
    if (h?.kind === 'line') props.onSelect(h.i)
    drag.current = { x, at: left.current + x / props.zoom, left: left.current, hit: h, lines: props.lines, sel: h?.kind === 'line' ? h.i : props.sel, key: `drag${++drags}`, moved: false }
  }
  const onMove = (e: React.PointerEvent) => {
    const [x, y] = place(e)
    const d = drag.current
    if (!d) {
      const h = hit(x, y, false)
      e.currentTarget.setAttribute('data-hit', h?.part ?? '')
      return
    }
    if (!d.moved && Math.abs(x - d.x) < 4) return
    d.moved = true
    if (!d.hit) {
      left.current = Math.max(0, d.left - (x - d.x) / props.zoom)
      free.current = performance.now() + 3000
      dirty.current = true
      return
    }
    const by = left.current + x / props.zoom - d.at
    const l = d.lines[d.sel]
    const set = (next: TimedLine) => props.onChange(d.lines.map((o, i) => (i === d.sel ? next : o)), d.key)
    if (d.hit.kind === 'line') {
      if (d.hit.part === 'body') set(moveLine(l, l.start! + by))
      else if (d.hit.part === 'start') props.onChange(setLineStart(d.lines, d.sel, l.start! + by), d.key)
      else props.onChange(setLineEnd(d.lines, d.sel, lineEnd(d.lines, d.sel)! + by), d.key)
      return
    }
    const words = l.words!
    // a word is moved by its borders: its end is where the next begins
    const k = d.hit.part === 'end' ? d.hit.k + 1 : d.hit.k
    if (k < words.length) set(setWordStart(l, k, words[k].start + by))
    else props.onChange(setLineEnd(d.lines, d.sel, words[k - 1].end + by), d.key)
  }
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = undefined
    dragging.current = false
    if (!d || d.moved || e.type === 'pointercancel') return
    if (d.hit?.kind === 'word') props.onSelect(d.sel, d.hit.k)
    else if (!d.hit) props.onSeek(Math.max(0, Math.min(props.duration, d.at)))
  }

  return (
    <canvas ref={canvas} className="tm-line" style={{ height: HEIGHT }} role="img" aria-label={props.label}
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
  )
}
