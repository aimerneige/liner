import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { LineText } from '../components/LineText'
import { engine } from '../core/engine'
import { lineProgress, useFrame, wordProgress } from '../core/hooks'
import type { LyricLine } from '../core/types'
import { useCue, useFitPhrase } from './cue'
import { Botanicals } from './Botanicals'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import './bloom.css'
import { Tr } from '../components/Tr'

function Butterfly({ line, intensity }: { line: LyricLine; intensity: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const route = useRef<{ x: number; width: number }[]>([])
  const pos = useRef<number | null>(null)
  const extent = useRef(0)
  useLayoutEffect(() => {
    const main = ref.current!.parentElement!.querySelector<HTMLElement>('.bl-main')!
    const measure = () => {
      // A single horizontal flight path would point at the wrong row after wrapping.
      ref.current!.hidden = main.offsetHeight > parseFloat(getComputedStyle(main).lineHeight) * 1.5
      extent.current = main.offsetWidth
      route.current = Array.from(main.querySelectorAll<HTMLElement>('.w'), (word) => ({
        x: word.offsetLeft,
        width: word.offsetWidth,
      }))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(main)
    return () => ro.disconnect()
  }, [line])

  useFrame(({ t, dt }) => {
    const el = ref.current
    if (!el || el.hidden || !intensity) return
    const stops = route.current
    let x = 0
    if (line.wordTimed) {
      for (let i = 0; i < stops.length; i++) {
        const p = wordProgress(line.words[i], t)
        x = stops[i].x + stops[i].width * p
        if (p < 1) break
      }
    } else {
      x = lineProgress(line, t) * extent.current
    }
    const delta = x - (pos.current ?? x)
    pos.current = x - delta * Math.exp(-dt * 11)
    const lift = Math.sin(t * 3.4) * 7 + engine.beat * 10 + Math.sin(lineProgress(line, t) * Math.PI) * 12
    const bank = Math.max(-25, Math.min(25, delta * 0.6)) + Math.sin(t * 3.4) * 10
    el.style.transform = `translate3d(${pos.current}px,${-lift * intensity}px,0) rotate(${bank}deg)`
  })

  return (
    <span className="bl-fly" ref={ref} aria-hidden>
      {[0, 1].map((side) => (
        <svg viewBox="0 0 50 74" key={side}>
          <g transform={side ? 'translate(50 0) scale(-1 1)' : undefined}>
            <path fill="#492620" d="M50 49Q32 84 19 63Q13 52 22 44C-2 41 -4 -1 9 2Q38 6 50 41Z" />
            <path fill="#f08a18" d="M46 43Q16 3 8 11Q9 42 46 43M44 47Q17 43 23 58Q32 71 44 47" />
            <path d="M43 42L14 21M43 43L12 32M43 46L25 56" fill="none" stroke="#702f1e" strokeWidth="1.6" />
            <path d="M12 7L15 8M22 11L24 12M28 16L30 18M23 65L26 66M30 67L33 67" stroke="white" strokeWidth="3" />
          </g>
        </svg>
      ))}
    </span>
  )
}

export default function Bloom({ track, settings, lyrics, accent }: StyleProps) {
  const { waiting, line, prev, next } = useCue(lyrics)
  const phrase = useFitPhrase<HTMLButtonElement>(line, settings, 0.68)
  return (
    <div className="st-bloom" style={{ '--bl-ink': accent, '--bl-dim': settings.bgDim } as CSSProperties}>
      <Botanicals intensity={settings.perf === 'eco' ? 0 : settings.intensity} />
      {line ? (
        <div className="bl-poem">
          {prev && (
            <button className="bl-neighbor before" key={'p' + prev.id} onClick={() => seekToLine(prev)}>
              {prev.text}
            </button>
          )}
          <button ref={phrase} className={'bl-line' + (waiting ? ' preview' : '')} onClick={() => seekToLine(line)} key={line.id}>
            <span className="bl-phrase">
              <LineText className="bl-main" words={line.words} text={line.text} pangu={settings.pangu} />
              {settings.intensity > 0 && <Butterfly line={line} intensity={settings.intensity} />}
            </span>
            {line.background && (
              <LineText className="bl-backing" words={line.background.words} pangu={settings.pangu} />
            )}
            {settings.showRoman && line.romanization && <span className="bl-roman lyr-roman">{line.romanization}</span>}
            {settings.showTranslation && line.translation && <Tr as="span" className="bl-tr">{line.translation}</Tr>}
          </button>
          {next && (
            <button className="bl-neighbor after" key={'n' + next.id} onClick={() => seekToLine(next)}>
              {next.text}
            </button>
          )}
        </div>
      ) : (
        <NoLyrics track={track} />
      )}
      <div className="bl-fibre" aria-hidden />
    </div>
  )
}
