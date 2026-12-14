import { useRef, type CSSProperties } from 'react'
import { useFrame, useLyricState, lineProgress } from '../core/hooks'
import { engine } from '../core/engine'
import { LineText } from '../components/LineText'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import { useT } from '../../i18n'
import type { LyricLine } from '../core/types'
import './zen.css'

const ENSO_LEN = 1000

function ZenLine({ line, role, pangu }: { line: LyricLine; role: 'cur' | 'prev'; pangu: boolean }) {
  const vertical = line.lang !== 'en' && line.lang !== 'ko'
  return (
    <div className={`zn-line ${role} ${vertical ? 'v' : 'h'}`} onClick={() => seekToLine(line)}>
      <LineText sync={role === 'cur'} className="zn-main" words={line.words} text={line.text} pangu={pangu} />
      {line.background && role === 'cur' && <div className="zn-bgv">{line.background.text}</div>}
    </div>
  )
}

export default function ZenStyle({ track, lyrics, accent, settings }: StyleProps) {
  const t = useT()
  const st = useLyricState(lyrics)
  const lines = lyrics?.lines ?? []
  const idx = st.index
  const cur = idx >= 0 ? lines[idx] : undefined
  const prev = idx > 0 ? lines[idx - 1] : undefined
  const ensoRef = useRef<SVGPathElement>(null)
  const lastOffset = useRef(-1)
  const tip = useRef<SVGCircleElement>(null)
  const ensoWrap = useRef<HTMLDivElement>(null)
  const breath = useRef(0)

  useFrame((f) => {
    // slow breathing — 4s in, 4s out — subtly deepened by the music's energy
    breath.current += f.dt * (engine.audio.paused ? 0.6 : 1)
    const b = (Math.sin((breath.current / 8) * Math.PI * 2) + 1) / 2
    if (ensoWrap.current) {
      ensoWrap.current.style.transform = `translate(-50%,-50%) scale(${(0.94 + b * 0.06 * settings.intensity + engine.bass * 0.03 * settings.intensity).toFixed(4)}) rotate(${(-20 + b * 3 * settings.intensity).toFixed(2)}deg)`
    }
    if (ensoRef.current) {
      const p = cur ? lineProgress(cur, f.t) : 0
      const shown = 0.04 + p * 0.9
      const path = ensoRef.current
      const offset = Math.round(ENSO_LEN * (1 - shown))
      if (offset !== lastOffset.current) {
        lastOffset.current = offset
        path.style.strokeDashoffset = String(offset)
        const point = path.getPointAtLength(shown * path.getTotalLength())
        tip.current?.setAttribute('transform', `translate(${point.x} ${point.y})`)
      }
    }
  })

  const han = track.title.match(/[\u3400-\u9fff]/g)
  const seal = (
    han?.length
      ? han.slice(0, 2)
      : Array.from(
          track.title
            .replace(/[^\p{L}]/gu, '')
            .slice(0, 2)
            .toUpperCase(),
        )
  ).concat(han?.length === 1 ? ['印'] : [])

  return (
    <div className="st-zen" style={{ '--seal': settings.accent ?? '#b33a2b', '--acc': accent } as CSSProperties}>
      <div className="zn-paper" />
      <div className="zn-wash a" />
      <div className="zn-wash b" />
      <div className="zn-enso" ref={ensoWrap}>
        <svg viewBox="0 0 400 400">
          <defs>
            <filter id="zn-brush" x="-20%" y="-20%" width="140%" height="140%">
              <feTurbulence type="fractalNoise" baseFrequency="0.04 0.9" numOctaves="2" seed="3" />
              <feDisplacementMap in="SourceGraphic" scale="9" />
              <feGaussianBlur stdDeviation="0.6" />
            </filter>
          </defs>
          <path
            ref={ensoRef}
            d="M 200 40 C 300 38, 362 110, 360 200 C 358 296, 290 362, 196 360 C 104 358, 40 292, 42 198 C 44 120, 96 58, 168 44"
            pathLength={ENSO_LEN}
            strokeDasharray={ENSO_LEN}
            strokeDashoffset={ENSO_LEN}
            filter={settings.perf === 'eco' ? undefined : 'url(#zn-brush)'}
          />
          <circle ref={tip} r="4.5" fill="var(--seal)" opacity="0.76" />
        </svg>
      </div>

      <div className="zn-seal">
        {seal.map((c, i) => (
          <span key={i}>{c}</span>
        ))}
      </div>
      <div className="zn-meta">
        <div>{track.title}</div>
        <div>{track.artist}</div>
      </div>

      {!lines.length && <NoLyrics track={track} hint={t('lyrics.lumina.zen.noLyricsHint')} />}

      <div className="zn-stage">
        {prev && <ZenLine key={'p' + prev.id} line={prev} role="prev" pangu={settings.pangu} />}
        {cur && !st.interlude && <ZenLine key={'c' + cur.id} line={cur} role="cur" pangu={settings.pangu} />}
      </div>
      {settings.showTranslation && cur?.translation && !st.interlude && (
        <div className="zn-tr" key={'t' + cur.id}>
          {cur.translation}
        </div>
      )}
    </div>
  )
}
