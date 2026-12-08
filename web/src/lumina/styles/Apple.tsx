import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { AmbientBg } from '../visual/AmbientBg'
import { Spectrum } from '../visual/Spectrum'
import { LineText } from '../components/LineText'
import { useFrame, useLyricState, paintWords } from '../core/hooks'
import { InterludeDots, NoLyrics, seekToLine, type StyleProps } from './common'
import './apple.css'

export default function AppleStyle({ track, lyrics, palette, settings }: StyleProps) {
  const st = useLyricState(lyrics)
  const viewRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [scroll, setScroll] = useState(0)
  const [manual, setManual] = useState<number | null>(null)
  const manualTimer = useRef<number>(0)
  const lines = lyrics?.lines ?? []
  const idx = st.index

  // compute scroll target so active line sits at ~36% of the viewport
  useLayoutEffect(() => {
    const list = listRef.current
    const view = viewRef.current
    if (!list || !view) return
    const target = list.querySelector<HTMLElement>(`[data-line="${Math.max(0, idx)}"]`)
    if (!target) return
    const y = target.offsetTop - view.clientHeight * 0.36 + (idx < 0 ? -80 : 0)
    setScroll(y)
  }, [idx, lines.length, st.interlude, settings.fontScale, settings.showTranslation])

  useEffect(() => {
    const ro = new ResizeObserver(() => {
      const list = listRef.current
      const view = viewRef.current
      const target = list?.querySelector<HTMLElement>(`[data-line="${Math.max(0, idx)}"]`)
      if (target && view) setScroll(target.offsetTop - view.clientHeight * 0.36)
    })
    if (viewRef.current) ro.observe(viewRef.current)
    return () => ro.disconnect()
  }, [idx])

  useFrame((f) => {
    const list = listRef.current
    if (!list) return
    for (let i = Math.max(0, idx - 1); i <= idx + 1 && i < lines.length; i++) {
      const el = list.querySelector<HTMLElement>(`[data-line="${i}"]`)
      if (!el) continue
      paintWords(el.querySelector('.ap-main'), lines[i].words, f.t)
      if (lines[i].background) paintWords(el.querySelector('.ap-bgv'), lines[i].background!.words, f.t)
    }
  })

  const onWheel = (e: React.WheelEvent) => {
    setManual((m) => (m ?? scroll) + e.deltaY)
    clearTimeout(manualTimer.current)
    manualTimer.current = window.setTimeout(() => setManual(null), 2600)
  }

  const y = manual ?? scroll
  const blurOn = settings.perf !== 'eco'

  return (
    <div className="st-apple" style={{ '--int': settings.intensity } as CSSProperties}>
      {settings.bgMode === 'solid' ? (
        <div
          className="ap-solid"
          style={{ background: `radial-gradient(120% 100% at 30% 30%, ${palette.dominant}, ${palette.dark})` }}
        />
      ) : (
        <AmbientBg
          cover={settings.bgMode === 'palette' ? undefined : track.cover}
          palette={palette}
          intensity={settings.intensity}
          brightness={palette.isDark ? 0.75 : 0.62}
          meshMix={settings.bgMode === 'palette' ? 1 : 0.2}
        />
      )}
      <div className="ap-shade" style={{ opacity: settings.bgDim }} />
      <aside className="ap-side">
        <div className="ap-cover-wrap">
          {track.cover ? <img className="ap-cover" src={track.cover} alt="" /> : <div className="ap-cover ph" />}
        </div>
        <div className="ap-meta">
          <div className="ap-title">{track.title}</div>
          <div className="ap-artist">{track.artist}</div>
          {settings.showSpectrum && <Spectrum variant="mirror" bars={40} color="rgba(255,255,255,.55)" className="ap-spec" />}
        </div>
      </aside>
      <div className={'ap-view' + (manual !== null ? ' manual' : '')} ref={viewRef} onWheel={onWheel}>
        {!lines.length ? (
          <NoLyrics track={track} />
        ) : (
          <div className="ap-list" ref={listRef}>
            {idx < 0 && st.interlude && (
              <InterludeDots
                className="ap-dots first"
                from={0}
                to={lines[0].start}
                style={{ transform: `translateY(${-y}px)` }}
              />
            )}
            {lines.map((l, i) => {
              const d = i - idx
              const dist = Math.abs(d)
              const active = i === idx && !st.gap
              const delay = manual !== null ? 0 : Math.max(0, Math.min(10, d + 1)) * 45
              return (
                <div key={l.id} style={{ display: 'contents' }}>
                  <div
                    data-line={i}
                    className={
                      'ap-line' +
                      (active ? ' active' : '') +
                      (d < 0 ? ' past' : '') +
                      (l.agent === 'v2' ? ' v2' : '') +
                      (l.agent === 'both' ? ' both' : '')
                    }
                    style={
                      {
                        transform: `translateY(${-y}px) scale(${active ? 1 : 0.965})`,
                        transitionDelay: `${delay}ms, ${delay}ms, 0ms, 0ms`,
                        filter: blurOn && !active && manual === null ? `blur(${Math.min(4, dist * 0.9)}px)` : 'none',
                      } as CSSProperties
                    }
                    onClick={() => seekToLine(l)}
                  >
                    <LineText className="ap-main" words={l.words} text={l.text} pangu={settings.pangu} />
                    {l.background && (
                      <div className="ap-bgv-wrap">
                        <LineText className="ap-bgv" words={l.background.words} pangu={settings.pangu} />
                      </div>
                    )}
                    {settings.showRoman && l.romanization && <div className="ap-roman">{l.romanization}</div>}
                    {settings.showTranslation && l.translation && <div className="ap-tr">{l.translation}</div>}
                  </div>
                  {i === idx && st.interlude && lines[i + 1] && (
                    <InterludeDots
                      className="ap-dots"
                      from={l.end}
                      to={lines[i + 1].start}
                      style={{ transform: `translateY(${-y}px)` }}
                    />
                  )}
                </div>
              )
            })}
            <div className="ap-tail" />
          </div>
        )}
      </div>
    </div>
  )
}
