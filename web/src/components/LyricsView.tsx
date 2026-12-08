import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { engine } from '../audio/engine'
import { clamp01, paintWords, useFrame, useLyricState } from '../audio/hooks'
import type { LyricLine, Lyrics } from '../lyrics/types'
import { LineText } from './LineText'
import './lyricsview.css'

export interface LyricsSettings {
  translation: boolean
  romaji: boolean
  scale: number
  blur: boolean
}

function seekToLine(line: LyricLine) {
  engine.seekLyric(line.start - 0.05)
  if (engine.audio.paused) void engine.play()
}

/** Breathing dots that fill while waiting for the next line. */
function InterludeDots({ from, to, style }: { from: number; to: number; style?: CSSProperties }) {
  const ref = useRef<HTMLDivElement>(null)
  useFrame((f) => {
    const el = ref.current
    if (!el) return
    const p = clamp01((f.t - from) / Math.max(0.1, to - from))
    for (let i = 0; i < el.children.length; i++)
      (el.children[i] as HTMLElement).style.setProperty('--dp', clamp01(p * 3 - i).toFixed(3))
    el.style.setProperty('--end', clamp01((f.t - (to - 0.5)) / 0.5).toFixed(3))
  })
  return (
    <div ref={ref} className="lv-dots interlude" style={style}>
      <i />
      <i />
      <i />
    </div>
  )
}

/**
 * Apple Music–style synced lyrics: word-by-word fill, staggered spring scroll,
 * distance blur, duet alignment, background vocals, translation and romaji.
 * Wheel/touch scrolling switches to free browsing for a few seconds.
 */
export function LyricsView({ lyrics, settings, plain }: { lyrics: Lyrics; settings: LyricsSettings; plain?: boolean }) {
  const st = useLyricState(lyrics)
  const viewRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [scroll, setScroll] = useState(0)
  const [manual, setManual] = useState<number | null>(null)
  const manualTimer = useRef(0)
  const touchY = useRef<number | null>(null)
  const lines = lyrics.lines
  const idx = plain ? -1 : st.index

  const target = () => {
    const list = listRef.current
    const view = viewRef.current
    if (!list || !view) return
    const el = list.querySelector<HTMLElement>(`[data-line="${Math.max(0, idx)}"]`)
    if (el) setScroll(el.offsetTop - view.clientHeight * 0.34 + (idx < 0 ? -60 : 0))
  }
  useLayoutEffect(target, [idx, lines, st.interlude, settings.scale, settings.translation, settings.romaji])
  useEffect(() => {
    const ro = new ResizeObserver(target)
    if (viewRef.current) ro.observe(viewRef.current)
    return () => ro.disconnect()
  })

  useFrame((f) => {
    const list = listRef.current
    if (!list || plain) return
    for (let i = Math.max(0, idx - 1); i <= idx + 1 && i < lines.length; i++) {
      const el = list.querySelector<HTMLElement>(`[data-line="${i}"]`)
      if (!el) continue
      paintWords(el.querySelector('.lv-main'), lines[i].words, f.t)
      if (lines[i].background) paintWords(el.querySelector('.lv-bgv'), lines[i].background!.words, f.t)
    }
  })

  const nudge = (dy: number) => {
    setManual((m) => Math.max(-200, (m ?? scroll) + dy))
    clearTimeout(manualTimer.current)
    manualTimer.current = window.setTimeout(() => setManual(null), 2800)
  }

  const y = plain ? (manual ?? 0) : (manual ?? scroll)

  return (
    <div
      className={'lv' + (manual !== null ? ' manual' : '') + (plain ? ' plain' : '')}
      ref={viewRef}
      style={{ '--scale': settings.scale } as CSSProperties}
      onWheel={(e) => nudge(e.deltaY)}
      onTouchStart={(e) => (touchY.current = e.touches[0].clientY)}
      onTouchMove={(e) => {
        if (touchY.current === null) return
        const yy = e.touches[0].clientY
        nudge(touchY.current - yy)
        touchY.current = yy
      }}
    >
      <div className="lv-list" ref={listRef}>
        {idx < 0 && st.interlude && !plain && lines[0] && (
          <InterludeDots from={0} to={lines[0].start} style={{ transform: `translateY(${-y}px)` }} />
        )}
        {lines.map((l, i) => {
          const d = i - idx
          const active = i === idx && !st.gap
          const delay = manual !== null || plain ? 0 : Math.max(0, Math.min(10, d + 1)) * 42
          const blur = settings.blur && !active && manual === null && !plain ? Math.min(3.5, Math.abs(d) * 0.8) : 0
          return (
            <div key={l.id} style={{ display: 'contents' }}>
              <div
                data-line={i}
                className={
                  'lv-line' +
                  (active ? ' active' : '') +
                  (d < 0 ? ' past' : '') +
                  (l.agent === 'v2' ? ' v2' : '') +
                  (l.agent === 'both' ? ' both' : '')
                }
                style={{
                  transform: `translateY(${-y}px) scale(${active || plain ? 1 : 0.96})`,
                  transitionDelay: `${delay}ms, ${delay}ms, 0ms, 0ms`,
                  filter: blur ? `blur(${blur.toFixed(1)}px)` : undefined,
                }}
                onClick={plain ? undefined : () => seekToLine(l)}
              >
                <LineText className="lv-main" words={l.words} text={l.text} />
                {l.background && (
                  <div className="lv-bgv-wrap">
                    <LineText className="lv-bgv" words={l.background.words} />
                  </div>
                )}
                {settings.romaji && l.romanization && <div className="lv-roman">{l.romanization}</div>}
                {settings.translation && l.translation && <div className="lv-tr">{l.translation}</div>}
              </div>
              {i === idx && st.interlude && lines[i + 1] && !plain && (
                <InterludeDots from={l.end} to={lines[i + 1].start} style={{ transform: `translateY(${-y}px)` }} />
              )}
            </div>
          )
        })}
        <div className="lv-tail" />
      </div>
    </div>
  )
}
