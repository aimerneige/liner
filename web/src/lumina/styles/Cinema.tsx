import { useRef, useState, type CSSProperties } from 'react'
import { useFrame, useLyricState, paintWords } from '../core/hooks'
import { LineText } from '../components/LineText'
import { AmbientBg } from '../visual/AmbientBg'
import { seekToLine, type StyleProps } from './common'
import './cinema.css'

function timecode(t: number) {
  t = Math.max(0, t)
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const s = Math.floor(t % 60)
  const f = Math.floor((t % 1) * 24)
  return [h, m, s, f].map((v) => String(v).padStart(2, '0')).join(':')
}

export default function CinemaStyle({ track, lyrics, palette, settings }: StyleProps) {
  const st = useLyricState(lyrics)
  const lines = lyrics?.lines ?? []
  const tcRef = useRef<HTMLSpanElement>(null)
  const subRef = useRef<HTMLDivElement>(null)
  const [opening, setOpening] = useState(true)
  const idx = st.index
  const cur = idx >= 0 && !st.gap ? lines[idx] : undefined
  const prev = useRef<{ id: number; node: typeof cur } | null>(null)
  const leaving = prev.current && prev.current.id !== cur?.id ? prev.current.node : undefined
  prev.current = { id: cur?.id ?? -1, node: cur }

  useFrame((f) => {
    if (tcRef.current) tcRef.current.textContent = timecode(f.t)
    if (cur && subRef.current) paintWords(subRef.current.querySelector('.cn-cur .cn-main'), cur.words, f.t)
    const first = lines[0]?.start ?? 8
    const o = f.t < first - 0.8
    if (o !== opening) setOpening(o)
  })

  const ending = lines.length > 0 && idx === lines.length - 1 && st.gap

  return (
    <div className="st-cinema" style={{ '--int': settings.intensity } as CSSProperties}>
      <div className="cn-weave">
        {track.cover && settings.bgMode !== 'palette' ? (
          <div className="cn-bg" style={{ backgroundImage: `url(${track.cover})` }} />
        ) : (
          <AmbientBg palette={palette} meshMix={1} brightness={0.5} saturate={0.8} intensity={0.5} speed={0.4} />
        )}
        <div className="cn-grade" />
        <div className="cn-vignette" style={{ opacity: 0.6 + settings.bgDim * 0.5 }} />
      </div>
      <div className="grain cn-grain" />

      <div className="cn-bar top">
        <span>
          SCENE {String(Math.max(1, idx + 1)).padStart(2, '0')} <i>·</i> TAKE 1
        </span>
        <span className="cn-tc" ref={tcRef}>
          00:00:00:00
        </span>
      </div>
      <div className="cn-bar bottom">
        <span>{track.title.toUpperCase()}</span>
        <span>2.39 : 1 · 24 FPS</span>
      </div>

      <div className={'cn-opening' + (opening ? ' show' : '')}>
        <div className="cn-op-small">A SONG BY</div>
        <div className="cn-op-artist">{track.artist}</div>
        <div className="cn-op-rule" />
        <div className="cn-op-title">{track.title}</div>
        {track.album && <div className="cn-op-small">{track.album}</div>}
      </div>

      {st.interlude && !opening && (
        <div className="cn-inter" key={'i' + idx}>
          <span>— instrumental —</span>
        </div>
      )}
      {ending && (
        <div className="cn-end" key="end">
          <div>THE END</div>
          <small>{track.artist}</small>
        </div>
      )}

      <div className="cn-subs" ref={subRef}>
        {cur && <div className="cn-flare" key={'f' + cur.id} />}
        {leaving && (
          <div className="cn-sub cn-out" key={'o' + leaving.id}>
            <div className="cn-main lt">{leaving.text}</div>
            {settings.showTranslation && leaving.translation && <div className="cn-tr">{leaving.translation}</div>}
          </div>
        )}
        {cur && (
          <div className="cn-sub cn-cur" key={'c' + cur.id} onClick={() => seekToLine(cur)}>
            <LineText className="cn-main" words={cur.words} text={cur.text} pangu={settings.pangu} />
            {cur.background && <div className="cn-bgv">({cur.background.text})</div>}
            {settings.showTranslation && cur.translation && <div className="cn-tr">{cur.translation}</div>}
          </div>
        )}
      </div>
    </div>
  )
}
