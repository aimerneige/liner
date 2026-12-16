import { useLayoutEffect, useRef } from 'react'
import { engine } from '../core/engine'
import { usePrefersReducedMotion } from '../core/hooks'
import { useStore, type SpectrumMode } from '../core/store'
import type { SpectrumHistory } from './spectrumHistory'
import { spectrumPainter } from './spectrumPainter'

interface Props {
  history: SpectrumHistory
  mode: SpectrumMode
  base: string
  edge: string
  paper: boolean
}

export function SpectrumVisual({ history, mode, base, edge, paper }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const perf = useStore(s => s.settings.perf)
  const intensity = useStore(s => s.settings.intensity)
  const reduced = usePrefersReducedMotion()

  useLayoutEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    const draw = spectrumPainter(ctx, { base, edge, paper })
    const still = reduced || !intensity
    const interval = 1000 / (perf === 'eco' ? 20 : perf === 'balanced' || mode === 'spectrogram' ? 30 : 60)
    const pixels = perf === 'eco' ? 180000 : perf === 'balanced' ? 480000 : 1050000
    let last = -Infinity
    let width = 0, height = 0
    const resize = () => {
      width = el.clientWidth
      height = el.clientHeight
      if (!width || !height) return
      const dpr = Math.min(2, Math.sqrt(pixels / (width * height)))
      el.width = Math.round(width * dpr)
      el.height = Math.round(height * dpr)
      ctx.setTransform(el.width / width, 0, 0, el.height / height, 0, 0)
      draw(mode, history, width, height)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    const stop = engine.subscribe(({ now }) => {
      if (document.hidden || now - last < interval - 1 || !width || !height) return
      if (history.count && (still || engine.audio.paused)) return
      // Wait for the first real frame before freezing a reduced-motion snapshot.
      if ((still || engine.audio.paused) && !engine.freq.some(Boolean)) return
      history.sample(engine.freq, engine.ctx?.sampleRate ?? 44100, engine.mediaTime, Math.min(.1, (now - last) / 1000))
      last = now
      draw(mode, history, width, height)
    })
    return () => {
      observer.disconnect()
      stop()
    }
  }, [history, mode, base, edge, paper, perf, reduced, intensity])

  return (
    <div className={'idle-visual iv-' + mode} aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  )
}
