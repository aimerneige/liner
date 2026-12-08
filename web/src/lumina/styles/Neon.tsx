import { useRef, type CSSProperties } from 'react'
import { useFrame, useLyricState, paintWords, lineProgress } from '../core/hooks'
import { engine } from '../core/engine'
import { LineText } from '../components/LineText'
import { Spectrum } from '../visual/Spectrum'
import { fmtTimePrecise } from '../core/text'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import './neon.css'

const HEX = '0123456789ABCDEF'
const hexLine = () => Array.from({ length: 8 }, () => HEX[(Math.random() * 16) | 0] + HEX[(Math.random() * 16) | 0]).join(' ')

export default function NeonStyle({ track, lyrics, accent, settings }: StyleProps) {
  const st = useLyricState(lyrics)
  const lines = lyrics?.lines ?? []
  const idx = st.index
  const cur = idx >= 0 ? lines[idx] : undefined
  const root = useRef<HTMLDivElement>(null)
  const lineRef = useRef<HTMLDivElement>(null)
  const hud = useRef<{
    tc?: HTMLElement | null
    bpm?: HTMLElement | null
    hex?: HTMLElement | null
    prog?: HTMLElement | null
    sig?: HTMLElement | null
  }>({})
  const lastHex = useRef(0)
  const glitchUntil = useRef(0)

  useFrame((f) => {
    const el = root.current
    if (!el) return
    const I = settings.intensity
    el.style.setProperty('--rgb', (1 + engine.bass * 7 * I + engine.beat * 4 * I).toFixed(2))
    el.style.setProperty('--speed', (0.4 + engine.energy * 2.2).toFixed(2))
    el.style.setProperty('--beat', (engine.beat * I).toFixed(3))
    if (cur && lineRef.current) {
      paintWords(lineRef.current.querySelector('.nn-main'), cur.words, f.t)
      if (cur.background) paintWords(lineRef.current.querySelector('.nn-bgv'), cur.background.words, f.t)
    }
    // random glitch bursts on strong beats
    if (engine.beat > 0.95 && Math.random() < 0.18 * I && f.now > glitchUntil.current) {
      glitchUntil.current = f.now + 180
      el.classList.add('glitching')
    } else if (f.now > glitchUntil.current && el.classList.contains('glitching')) el.classList.remove('glitching')
    const H = hud.current
    if (H.tc) H.tc.textContent = fmtTimePrecise(f.t)
    if (H.bpm) H.bpm.textContent = engine.bpm ? String(engine.bpm).padStart(3, '0') : '---'
    if (H.prog && cur) H.prog.style.transform = `scaleX(${lineProgress(cur, f.t)})`
    if (H.sig) H.sig.style.setProperty('--sig', engine.energy.toFixed(2))
    if (H.hex && f.now - lastHex.current > 90) {
      lastHex.current = f.now
      const rows = H.hex.textContent!.split('\n').slice(-5)
      rows.push(hexLine())
      H.hex.textContent = rows.join('\n')
    }
  })

  return (
    <div className="st-neon" ref={root} style={{ '--neon': accent } as CSSProperties}>
      <div className="nn-sky" />
      <div className="nn-sun" />
      {settings.showSpectrum && (
        <Spectrum className="nn-city" variant="neon" bars={72} color="#ff00c8" color2="#00f0ff" gain={1.1} />
      )}
      <div className="nn-horizon" />
      <div className="nn-floor">
        <div className="nn-grid" />
      </div>
      <div className="nn-scan" />
      <div className="nn-noise grain" />

      <div className="nn-frame">
        <i className="tl" />
        <i className="tr" />
        <i className="bl" />
        <i className="br" />
      </div>
      <div className="nn-hud left">
        <div className="nn-brand">LUMINA://NEURAL_LINK</div>
        <div>
          TRK <b>{track.title}</b>
        </div>
        <div>
          SRC <b>{track.artist}</b>
        </div>
        <div>
          T+ <b ref={(e) => void (hud.current.tc = e)}>00:00.00</b>
        </div>
      </div>
      <div className="nn-hud right">
        <div>
          BPM <b ref={(e) => void (hud.current.bpm = e)}>---</b>
        </div>
        <div className="nn-sig" ref={(e) => void (hud.current.sig = e)}>
          SIG{' '}
          <span>
            <i />
            <i />
            <i />
            <i />
            <i />
          </span>
        </div>
        <div>
          LN <b>{String(Math.max(0, idx + 1)).padStart(3, '0')}</b>/{String(lines.length).padStart(3, '0')}
        </div>
      </div>
      <pre className="nn-hex" ref={(e) => void (hud.current.hex = e)}>
        {'\n\n\n\n\n'}
      </pre>

      {!lines.length && <NoLyrics track={track} hint="// NO LYRIC STREAM DETECTED" />}

      <div className="nn-stage">
        {lines[idx - 1] && (
          <div className="nn-prev" key={'p' + (idx - 1)} onClick={() => seekToLine(lines[idx - 1])}>
            {lines[idx - 1].text}
          </div>
        )}
        {cur && !st.interlude && (
          <div
            className={'nn-line' + (st.gap ? ' done' : '')}
            key={cur.id}
            ref={lineRef}
            data-text={cur.text}
            onClick={() => seekToLine(cur)}
          >
            <LineText className="nn-main" words={cur.words} text={cur.text} pangu={settings.pangu} />
            <div className="nn-ghost a" aria-hidden>
              {cur.text}
            </div>
            <div className="nn-ghost b" aria-hidden>
              {cur.text}
            </div>
            {cur.background && <LineText className="nn-bgv" words={cur.background.words} pangu={settings.pangu} />}
            <div className="nn-prog">
              <i ref={(e) => void (hud.current.prog = e)} />
            </div>
            {settings.showTranslation && cur.translation && <div className="nn-tr">// {cur.translation}</div>}
          </div>
        )}
        {st.interlude && <div className="nn-inter">[ SIGNAL_INTERLUDE ]</div>}
        {lines[idx + 1] && (
          <div className="nn-next" key={'n' + (idx + 1)} onClick={() => seekToLine(lines[idx + 1])}>
            &gt; {lines[idx + 1].text}
            <span className="nn-caret" />
          </div>
        )}
      </div>
    </div>
  )
}
