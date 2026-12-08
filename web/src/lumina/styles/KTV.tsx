import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { useFrame, useLyricState, paintWords, wordProgress } from '../core/hooks'
import { engine } from '../core/engine'
import type { LyricLine } from '../core/types'
import { LineText } from '../components/LineText'
import { AmbientBg } from '../visual/AmbientBg'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import { useStore } from '../core/store'
import './ktv.css'

const AGENT_COLORS = { v1: '#2aa7ff', v2: '#ff4f9a', both: '#35e08b' }

function KtvRow({
  line,
  prevEnd,
  side,
  color,
  showTr,
  pangu,
}: {
  line?: LyricLine
  prevEnd: number
  side: 'a' | 'b'
  color: string
  showTr: boolean
  pangu: boolean
}) {
  const wrap = useRef<HTMLDivElement>(null)
  const base = useRef<HTMLDivElement>(null)
  const fill = useRef<HTMLDivElement>(null)
  const dots = useRef<HTMLDivElement>(null)
  const bgv = useRef<HTMLDivElement>(null)
  const pos = useRef<{ l: number; w: number }[]>([])
  const total = useRef(1)

  // measure word positions & fit the line into the available width
  useLayoutEffect(() => {
    const measure = () => {
      const b = base.current
      const w = wrap.current
      if (!b || !w) return
      const lw = b.parentElement!.parentElement!
      lw.style.setProperty('--fit', '1')
      const spans = Array.from(b.querySelectorAll<HTMLElement>('[data-w]'))
      pos.current = spans.map((s) => ({ l: s.offsetLeft, w: s.offsetWidth }))
      total.current = b.scrollWidth
      const avail = (w.parentElement?.clientWidth ?? w.clientWidth) * 0.92
      const fit = Math.min(1, avail / Math.max(1, lw.scrollWidth))
      lw.style.setProperty('--fit', fit.toFixed(3))
    }
    measure()
    const ro = new ResizeObserver(measure)
    if (wrap.current) ro.observe(wrap.current)
    void document.fonts?.ready.then(measure)
    return () => ro.disconnect()
  }, [line])

  useFrame((f) => {
    if (!line || !fill.current) return
    const t = f.t
    const words = line.words
    let x = 0
    for (let i = 0; i < words.length; i++) {
      const w = words[i]
      const p = pos.current[i]
      if (!p) break
      if (t >= w.end) x = p.l + p.w
      else if (t > w.start) {
        x = p.l + p.w * wordProgress(w, t)
        break
      } else break
    }
    const pct = Math.min(100, (x / Math.max(1, total.current)) * 100)
    fill.current.style.clipPath = `inset(-30% ${(100 - pct).toFixed(3)}% -30% -2%)`
    // countdown dots before the line, if preceded by a long gap
    if (dots.current) {
      const gap = line.start - prevEnd
      const left = line.start - t
      const n = gap > 2.5 && left > 0 && left < 3.2 ? Math.ceil(left / 0.8) : 0
      if (dots.current.dataset.n !== String(n)) dots.current.dataset.n = String(n)
    }
    if (line.background && bgv.current) paintWords(bgv.current, line.background.words, t)
  })

  if (!line) return <div className={`ktv-row ${side}`} ref={wrap} />
  const singer = line.agent === 'v2' ? '女' : line.agent === 'both' ? '合' : line.agent === 'v1' ? '男' : ''
  return (
    <div className={`ktv-row ${side}`} ref={wrap} style={{ '--fillc': color } as CSSProperties} onClick={() => seekToLine(line)}>
      {line.background && (
        <div className="ktv-bgv" ref={bgv}>
          <span className="ktv-bgv-tag">伴</span>
          <LineText words={line.background.words} pangu={pangu} />
        </div>
      )}
      <div className="ktv-line-wrap">
        <div className="ktv-dots" ref={dots}>
          <i />
          <i />
          <i />
          <i />
        </div>
        {singer && <span className="ktv-singer">{singer}</span>}
        <div className="ktv-stack">
          <div className="ktv-base" ref={base}>
            <LineText words={line.words} text={line.text} pangu={pangu} />
          </div>
          <div className="ktv-fill" ref={fill} aria-hidden>
            <LineText words={line.words} text={line.text} pangu={pangu} />
          </div>
        </div>
      </div>
      {showTr && line.translation && <div className="ktv-tr">{line.translation}</div>}
    </div>
  )
}

export default function KTVStyle({ track, lyrics, palette, settings }: StyleProps) {
  const st = useLyricState(lyrics)
  const lines = lyrics?.lines ?? []
  const [karaoke, setKaraoke] = useState(engine.karaoke)
  const [showTitle, setShowTitle] = useState(true)
  const toast = useStore((s) => s.toast)

  useFrame((f) => {
    const first = lines[0]?.start ?? 6
    const want = f.t < Math.min(first - 3.4, 9) && f.t >= 0
    if (want !== showTitle) setShowTitle(want)
  })

  useEffect(() => () => engine.setKaraoke(false), [])

  let baseIdx = st.index < 0 ? 0 : st.gap ? st.index + 1 : st.index
  if (baseIdx >= lines.length) baseIdx = lines.length - 1
  const evenIdx = baseIdx % 2 === 0 ? baseIdx : baseIdx + 1
  const oddIdx = baseIdx % 2 === 1 ? baseIdx : baseIdx + 1
  const colorOf = (l?: LyricLine) => {
    if (!l) return AGENT_COLORS.v1
    if (l.agent === 'v1' || !l.agent) return settings.accent ?? AGENT_COLORS.v1
    return AGENT_COLORS[l.agent]
  }
  const rowA = lines[evenIdx]
  const rowB = lines[oddIdx]

  return (
    <div className="st-ktv">
      {settings.bgMode === 'solid' ? (
        <div className="ktv-solid" />
      ) : track.cover && settings.bgMode !== 'palette' ? (
        <div className="ktv-bg" style={{ backgroundImage: `url(${track.cover})` }} />
      ) : (
        <AmbientBg palette={palette} intensity={settings.intensity} meshMix={1} />
      )}
      <div className="ktv-bokeh">
        {Array.from({ length: 14 }, (_, i) => (
          <i
            key={i}
            style={
              {
                '--x': `${(i * 37) % 100}%`,
                '--s': `${40 + ((i * 53) % 120)}px`,
                '--d': `${14 + ((i * 7) % 12)}s`,
                '--dl': `${-i * 1.7}s`,
              } as CSSProperties
            }
          />
        ))}
      </div>
      <div className="ktv-shade" style={{ opacity: 0.4 + settings.bgDim }} />

      <div className="ktv-top">
        <div className="ktv-chip">
          <b>KTV</b> {track.title}
        </div>
        <button
          className={'ktv-mode' + (karaoke ? ' on' : '')}
          onClick={() => {
            const n = !karaoke
            engine.setKaraoke(n)
            setKaraoke(n)
            toast(n ? '伴奏模式：已消除人声（中置声道）' : '原唱模式')
          }}
        >
          <span>原唱</span>
          <span>伴唱</span>
        </button>
      </div>

      <div className={'ktv-title' + (showTitle && lines.length ? ' show' : '')}>
        <div className="ktv-title-main" data-text={track.title}>
          {track.title}
        </div>
        <div className="ktv-title-sub">演唱：{track.artist}</div>
        {track.album && <div className="ktv-title-sub small">专辑：{track.album}</div>}
      </div>

      {!lines.length ? (
        <NoLyrics track={track} />
      ) : (
        <div className={'ktv-rows' + (showTitle ? ' hide' : '')}>
          <KtvRow
            key={'a' + evenIdx}
            line={rowA}
            prevEnd={lines[evenIdx - 1]?.end ?? 0}
            side="a"
            color={colorOf(rowA)}
            showTr={settings.showTranslation}
            pangu={settings.pangu}
          />
          <KtvRow
            key={'b' + oddIdx}
            line={rowB}
            prevEnd={lines[oddIdx - 1]?.end ?? 0}
            side="b"
            color={colorOf(rowB)}
            showTr={settings.showTranslation}
            pangu={settings.pangu}
          />
        </div>
      )}
    </div>
  )
}
