import { useLayoutEffect, useRef, type CSSProperties } from 'react'
import { LineText } from '../components/LineText'
import { engine } from '../core/engine'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import { useCue, useFitPhrase } from './cue'
import { createConcert, type Venue } from './concert/scene'
import './live.css'
import { Tr } from '../components/Tr'

export function Concert({ venue, settings, lyrics, track, accent }: StyleProps & { venue: Venue }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { line, waiting } = useCue(lyrics)
  const text = useFitPhrase(line, settings, 0.16)
  // Translations, backing vocals and romaji can wrap independently. Keep the
  // entire group clear of the stage equipment after fitting the lead line.
  useLayoutEffect(() => {
    const area = text.current
    const phrase = area?.querySelector('button')
    if (!area || !phrase) return
    const fit = new ResizeObserver(() => {
      const scale = Math.min(1, area.clientHeight * 0.3 / Math.max(phrase.offsetHeight, 1))
      phrase.style.scale = String(scale)
    })
    fit.observe(area)
    fit.observe(phrase)
    return () => fit.disconnect()
  }, [line?.id, text])

  const { perf } = settings
  const intensity = useRef(settings.intensity)
  intensity.current = settings.intensity
  const beatSync = useRef(settings.beatSync)
  beatSync.current = settings.beatSync
  useLayoutEffect(() => {
    const el = canvas.current!
    const scene = createConcert(el, venue, perf)
    if (!scene) return

    let last = -Infinity
    const interval = 1000 / (perf === 'eco' ? 20 : perf === 'balanced' ? 30 : 60)
    let strength = intensity.current
    const draw = () => {
      strength = intensity.current
      scene.draw(engine.mediaTime * strength, engine.beat * strength, engine.bass * strength, {
        phase: engine.groove.phase,
        lock: beatSync.current ? Math.min(1, engine.groove.lock * strength) : 0,
      })
    }
    const resize = new ResizeObserver(() => {
      scene.resize()
      draw()
    })
    const onLost = (e: Event) => e.preventDefault()
    resize.observe(el)
    el.addEventListener('webglcontextlost', onLost)
    el.addEventListener('webglcontextrestored', draw)
    const unsubscribe = engine.subscribe(({ now }) => {
      if (document.hidden || now - last < interval - 1) return
      if (strength === intensity.current && (!strength || engine.audio.paused)) return
      last = now
      draw()
    })
    return () => {
      unsubscribe()
      resize.disconnect()
      el.removeEventListener('webglcontextlost', onLost)
      el.removeEventListener('webglcontextrestored', draw)
      scene.dispose()
    }
  }, [venue, perf])

  return (
    <div className={'concert st-' + venue} style={{ '--live-accent': accent } as CSSProperties}>
      <canvas ref={canvas} aria-hidden />
      <div className="concert-shade" style={{ opacity: settings.bgDim }} />
      {line ? (
        <div className="concert-lyrics" key={line.id} ref={text}>
          <button className="concert-phrase" onClick={() => seekToLine(line)}>
            <LineText className="concert-main" words={line.words} text={line.text} pangu={settings.pangu} />
            {line.background && <LineText className="concert-echo" words={line.background.words} pangu={settings.pangu} />}
            {settings.showRoman && line.romanization && <span className="concert-roman">{line.romanization}</span>}
            {settings.showTranslation && line.translation && <Tr as="span">{line.translation}</Tr>}
            {waiting && <span className="concert-cue" aria-hidden>•••</span>}
          </button>
        </div>
      ) : <NoLyrics track={track} />}
    </div>
  )
}

export default function Dome(props: StyleProps) {
  return <Concert {...props} venue="live" />
}
