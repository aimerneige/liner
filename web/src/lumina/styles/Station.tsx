import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { TrainFront } from 'lucide-react'
import { Spectrum } from '../visual/Spectrum'
import { LineText } from '../components/LineText'
import { engine } from '../core/engine'
import { lineProgress, useFrame, wordProgress } from '../core/hooks'
import { fmtTime, langAttr } from '../core/text'
import type { LyricLine } from '../core/types'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import { useCue } from './cue'
import { layoutFlaps } from './flaps'
import './station.css'

// The outgoing top half occludes the new face until it reaches the hinge.
// The underside then completes the bottom half of the new glyph.
function Flap({ value, from, delay }: { value: string; from: string; delay: number }) {
  return (
    <span className="sf-flap" style={{ '--lag': delay + 'ms' } as CSSProperties} aria-hidden>
      <i className="sf-upper" data-char={value} />
      <i className="sf-lower" data-char={from} />
      {value !== from && <i className="sf-upper sf-out" data-char={from} />}
      {value !== from && <i className="sf-lower sf-in" data-char={value} />}
    </span>
  )
}

function Clock() {
  const [time, setTime] = useState(Math.floor(engine.mediaTime))
  useFrame(() => {
    const second = Math.floor(engine.mediaTime)
    if (time !== second) setTime(second)
  })
  const value = fmtTime(time).padStart(5, '0')
  const previous = fmtTime(time - 1).padStart(value.length, '0')
  return (
    <span className="sf-clock" aria-label={value}>
      {Array.from(value, (digit, i) =>
        digit === ':' ? <b key={i}>:</b> : <Flap key={i + digit} value={digit} from={previous[i]} delay={0} />,
      )}
    </span>
  )
}

function Board({ line, previous, settings }: Pick<StyleProps, 'settings'> & { line: LyricLine; previous?: LyricLine }) {
  const el = useRef<HTMLButtonElement>(null)
  const [box, setBox] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      setBox({ width, height })
    })
    ro.observe(el.current!)
    return () => ro.disconnect()
  }, [])
  const layout = useMemo(() => {
    if (!box.width || !box.height) return
    const fit = (l: LyricLine) => layoutFlaps(l.words, box.width, box.height, settings.fontScale, settings.pangu)
    return { ...fit(line), before: previous && fit(previous).rows }
  }, [box, line, previous, settings.fontScale, settings.pangu])

  useLayoutEffect(() => {
    const groups = line.words.map(() => [] as HTMLElement[])
    el.current!.querySelectorAll<HTMLElement>('[data-note]').forEach((node) => {
      groups[Number(node.dataset.note)].push(node)
    })
    let last = NaN
    const paint = (t: number) => {
      if (last === t) return
      last = t
      groups.forEach((cells, i) => {
        const head = wordProgress(line.words[i], t) * cells.length
        cells.forEach((node, j) => {
          const state = head <= j ? 'ready' : head >= j + 1 ? 'lit' : 'on'
          if (node.dataset.light !== state) node.dataset.light = state
        })
      })
    }
    paint(engine.time)
    return engine.subscribe(({ t }) => paint(t))
  }, [layout, line])

  return (
    <button className="sf-board" ref={el} onClick={() => seekToLine(line)} lang={langAttr(line.lang)}>
      <span className="sf-transcript">{line.text}</span>
      {layout && (
        <span
          className="sf-grid"
          key={line.id}
          style={
            {
              '--pitch': layout.pitch + 'px',
              '--ratio': layout.aspect,
              '--cols': layout.columns,
              '--flip': Math.min(155, Math.max(55, (line.end - line.start) * 160)) + 'ms',
            } as CSSProperties
          }
        >
          {layout.rows.map((row, y) =>
            row.map((tile, x) => {
              const from = layout.before?.[y]?.[x]?.char ?? ''
              const value = tile?.char ?? ''
              const delay = (x / layout.columns + y * 0.25) * Math.min(180, (line.end - line.start) * 210)
              return (
                <span key={y + '-' + x} data-note={tile?.word}>
                  <Flap value={value} from={from} delay={delay} />
                </span>
              )
            }),
          )}
        </span>
      )}
    </button>
  )
}

function Stop({ line, past }: { line?: LyricLine; past?: boolean }) {
  if (!line) return <div className="sf-stop" />
  return (
    <button className={'sf-stop' + (past ? ' past' : '')} onClick={() => seekToLine(line)}>
      <span>{fmtTime(line.start).padStart(5, '0')}</span>
      <i />
      <span key={line.id}>{line.text}</span>
    </button>
  )
}

export default function Station({ track, lyrics, settings, accent }: StyleProps) {
  const { at: index, line, prev, next } = useCue(lyrics)
  const count = lyrics?.lines.length ?? 0
  const route = useRef<HTMLDivElement>(null)
  useFrame(({ t }) => {
    if (!route.current || !line) return
    const progress = (index + lineProgress(line, t)) / count
    route.current.style.setProperty('--position', `${progress * 100}%`)
  })

  return (
    <div
      className="st-station"
      style={{ '--signal': settings.accent ?? '#ffc355', '--dusk': accent, '--dim': settings.bgDim } as CSSProperties}
    >
      <div className="sf-roof" aria-hidden />
      <div className="sf-train" aria-hidden />
      <div className="sf-case">
        <header className="sf-head">
          <TrainFront className="sf-icon" strokeWidth={2.2} />
          <div className="sf-meta">
            <strong>{track.title}</strong>
            <span>{track.artist}</span>
          </div>
          {settings.showSpectrum && <Spectrum variant="bars" className="sf-levels" color="#241d15" bars={24} />}
          <Clock />
        </header>
        {line ? (
          <>
            <Stop line={prev} past />
            <Board line={line} previous={prev} settings={settings} />
            <div className="sf-sub" key={line.id}>
              {line.background && <LineText words={line.background.words} pangu={settings.pangu} />}
              {settings.showRoman && line.romanization && <em>{line.romanization}</em>}
              {settings.showTranslation && line.translation && <span>{line.translation}</span>}
            </div>
            <Stop line={next} />
            <div className="sf-route">
              <b>{String(index + 1).padStart(2, '0')}</b>
              <div ref={route} style={{ '--stations': Math.min(count, 32) } as CSSProperties}>
                <i />
              </div>
              <span>{String(count).padStart(2, '0')}</span>
            </div>
          </>
        ) : (
          <NoLyrics track={track} />
        )}
      </div>
    </div>
  )
}
