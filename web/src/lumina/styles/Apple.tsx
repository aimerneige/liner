import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { AmbientBg } from '../visual/AmbientBg'
import { backdropPhotos, PhotoBackdrop } from '../visual/PhotoBackdrop'
import { Spectrum } from '../visual/Spectrum'
import { LineText } from '../components/LineText'
import { useLyricScroll, useLyricState } from '../core/hooks'
import { InterludeDots, NoLyrics, seekToLine, type StyleProps } from './common'
import './apple.css'
import { Tr } from '../components/Tr'

export default function AppleStyle({ track, lyrics, palette, settings }: StyleProps) {
  const st = useLyricState(lyrics)
  const [manual, setManual] = useState<number | null>(null)
  const manualTimer = useRef<number>(0)
  const lines = lyrics?.lines ?? []
  const idx = st.index

  const { viewRef, listRef, y: scroll } = useLyricScroll(lines, idx, 0.36, settings)
  useEffect(() => () => clearTimeout(manualTimer.current), [])

  const onWheel = (e: React.WheelEvent) => {
    const list = listRef.current
    const view = viewRef.current
    if (!list || !view) return
    const first = list.querySelector<HTMLElement>('[data-line]')!
    const last = list.querySelector<HTMLElement>(`[data-line="${lines.length - 1}"]`)!
    const min = first.offsetTop - view.clientHeight * 0.36
    const max = Math.max(last.offsetTop - view.clientHeight * 0.36, last.offsetTop + last.offsetHeight - view.clientHeight * 0.82)
    setManual((m) => Math.max(min, Math.min(max, (m ?? scroll) + e.deltaY)))
    clearTimeout(manualTimer.current)
    manualTimer.current = window.setTimeout(() => setManual(null), 2600)
  }

  const y = manual ?? scroll
  const blurOn = settings.perf !== 'eco' && settings.intensity > 0
  const photos = backdropPhotos(track, settings.bgMode)

  return (
    <div className="st-apple" style={{ '--int': settings.intensity } as CSSProperties}>
      {photos ? (
        <PhotoBackdrop photos={photos === 'wait' ? [] : photos} still={settings.intensity === 0} />
      ) : settings.bgMode === 'solid' ? (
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
          {track.altTitle && <div className="alt-title">{track.altTitle}</div>}
          <div className="ap-artist">{track.artist}</div>
          {!!lines.length && settings.showSpectrum && <Spectrum variant="mirror" bars={40} color="rgba(255,255,255,.55)" className="ap-spec" />}
        </div>
      </aside>
      <div className={'ap-view' + (manual !== null ? ' manual' : '')} onWheel={onWheel}>
        {!!lines.length && <div className="ap-area" ref={viewRef} />}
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
              const delay = manual !== null ? 0 : Math.max(0, Math.min(4, d + 1)) * 24
              return (
                <div key={l.id} style={{ display: 'contents' }}>
                  <div
                    data-line={i}
                    aria-current={active}
                    data-near={dist === 1 || undefined}
                    className={
                      'ap-line' +
                      (active ? ' active' : '') +
                      (l.wordTimed ? ' timed' : '') +
                      (d < 0 ? ' past' : '') +
                      (l.agent === 'v2' ? ' v2' : '') +
                      (l.agent === 'both' ? ' both' : '')
                    }
                    style={
                      {
                        transform: `translateY(${-y}px) scale(${active ? 1 : 0.965})`,
                        transitionDelay: `${delay}ms, ${delay}ms, 0ms, 0ms`,
                        filter: blurOn && dist > 1 && dist < 8 && manual === null ? `blur(${Math.min(3, (dist - 1) * 0.7)}px)` : 'none',
                      } as CSSProperties
                    }
                    onClick={() => seekToLine(l)}
                  >
                    <LineText sync={active} className="ap-main" words={l.words} text={l.text} pangu={settings.pangu} />
                    {l.background && (
                      <div className="ap-bgv-wrap">
                        <LineText sync={active} className="ap-bgv" words={l.background.words} pangu={settings.pangu} />
                      </div>
                    )}
                    {settings.showRoman && l.romanization && <div className="ap-roman lyr-roman">{l.romanization}</div>}
                    {settings.showTranslation && l.translation && <Tr className="ap-tr">{l.translation}</Tr>}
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
