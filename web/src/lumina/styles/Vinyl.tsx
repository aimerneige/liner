import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { useFrame, useLyricState, paintWords } from '../core/hooks'
import { engine } from '../core/engine'
import { LineText } from '../components/LineText'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import { useT } from '../../i18n'
import './vinyl.css'

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII']

export default function VinylStyle({ track, lyrics, palette, settings }: StyleProps) {
  const t = useT()
  const st = useLyricState(lyrics)
  const lines = lyrics?.lines ?? []
  const idx = st.index
  const recRef = useRef<HTMLDivElement>(null)
  const armRef = useRef<HTMLDivElement>(null)
  const needleRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)
  const [y, setY] = useState(0)
  const phys = useRef({ angle: 0, omega: 0, arm: -32, vu: 0 })

  useFrame((f) => {
    const P = phys.current
    const playing = !engine.audio.paused
    // 33⅓ rpm = 200°/s ; spin-up is quick, spin-down coasts like a real platter
    const target = playing ? 200 : 0
    const k = playing ? 3.2 : 1.1
    P.omega += (target - P.omega) * Math.min(1, f.dt * k)
    P.angle = (P.angle + P.omega * f.dt) % 360
    if (recRef.current) recRef.current.style.transform = `rotate(${P.angle.toFixed(2)}deg)`
    // tonearm: rest at -32°, tracks from outer (0°) to inner groove (24°)
    const d = engine.audio.duration || 1
    const armTarget = playing || engine.mediaTime > 0.5 ? 2 + (engine.mediaTime / d) * 22 : -32
    P.arm += (armTarget - P.arm) * Math.min(1, f.dt * 2.2)
    if (armRef.current) {
      armRef.current.style.transform = `rotate(${P.arm.toFixed(2)}deg)`
      armRef.current.classList.toggle('lifted', Math.abs(armTarget - P.arm) > 1.5)
    }
    // VU meter with ballistic smoothing
    P.vu += (Math.min(1, engine.energy * 2.2) - P.vu) * Math.min(1, f.dt * 9)
    if (needleRef.current) needleRef.current.style.transform = `rotate(${(-48 + P.vu * 96).toFixed(1)}deg)`
    if (listRef.current) {
      const el = listRef.current.querySelector<HTMLElement>(`[data-line="${idx}"] .vn-main`)
      if (el && lines[idx]) paintWords(el, lines[idx].words, f.t)
    }
  })

  useLayoutEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-line="${Math.max(0, idx)}"]`)
    const sheet = sheetRef.current
    if (el && sheet) setY(Math.max(0, el.offsetTop - sheet.clientHeight * 0.38))
  }, [idx, lines.length, settings.fontScale, settings.showTranslation])

  return (
    <div className="st-vinyl" style={{ '--label': palette.vibrant } as CSSProperties}>
      <div className="vn-room" />
      <div className="vn-leak" />
      <div className="vn-dust">
        {Array.from({ length: 24 }, (_, i) => (
          <i
            key={i}
            style={
              {
                left: `${(i * 41) % 100}%`,
                top: `${(i * 67) % 100}%`,
                '--d': `${8 + (i % 7) * 2}s`,
                '--dl': `${-i * 0.9}s`,
              } as CSSProperties
            }
          />
        ))}
      </div>

      <div className="vn-layout">
        <div className="vn-deck">
          <div className="vn-plinth">
            <div className="vn-platter">
              <div className="vn-strobe" />
              <div className="vn-record" ref={recRef}>
                <div className="vn-grooves" />
                <div className="vn-label">
                  {track.cover ? <img src={track.cover} alt="" /> : <div className="vn-label-ph" />}
                  <div className="vn-label-text">
                    <span>{track.artist}</span>
                    <span>33⅓ RPM · STEREO</span>
                  </div>
                </div>
              </div>
              <div className="vn-sheen" />
              <div className="vn-spindle" />
            </div>
            <div className="vn-arm-base" />
            <div className="vn-arm" ref={armRef}>
              <div className="vn-arm-rod">
                <div className="vn-arm-head" />
              </div>
              <div className="vn-arm-weight" />
            </div>
            <div className="vn-vu">
              <div className="vn-vu-scale">
                <span>-20</span>
                <span>-7</span>
                <span>0</span>
                <span className="red">+3</span>
              </div>
              <div className="vn-vu-needle" ref={needleRef} />
              <div className="vn-vu-label">VU</div>
            </div>
            <div className="vn-badge">LUMINA · HI-FI</div>
          </div>
        </div>

        <div className="vn-sheet" ref={sheetRef}>
          <div className="vn-sheet-head">
            <div className="vn-side">SIDE A · TRACK 01</div>
            <div className="vn-title">{track.title}</div>
            <div className="vn-artist">— {track.artist}</div>
          </div>
          {!lines.length ? (
            <NoLyrics track={track} hint={t('lyrics.lumina.vinyl.noLyricsHint')} />
          ) : (
            <div className="vn-scroll">
              <div className="vn-list" ref={listRef} style={{ transform: `translateY(${-y}px)` }}>
                {lines.map((l, i) => (
                  <div
                    key={l.id}
                    data-line={i}
                    className={'vn-line' + (i === idx ? ' on' : i < idx ? ' past' : '')}
                    onClick={() => seekToLine(l)}
                  >
                    <span className="vn-no">{ROMAN[i % 12]}</span>
                    <div>
                      <LineText className="vn-main" words={l.words} text={l.text} pangu={settings.pangu} />
                      {settings.showTranslation && l.translation && <div className="vn-tr">{l.translation}</div>}
                    </div>
                  </div>
                ))}
                <div style={{ height: '40vh' }} />
              </div>
            </div>
          )}
        </div>
      </div>
      <div className="grain vn-grain" />
      <div className="vn-flicker" />
    </div>
  )
}
