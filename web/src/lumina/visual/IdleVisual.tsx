import { useLayoutEffect, useRef, useState } from 'react'
import { usePrefersReducedMotion } from '../core/hooks'
import { engine } from '../core/engine'
import { useStore } from '../core/store'
import { createSculpture, type Sound } from './sculpture'
import { bandsLog } from './Spectrum'
import { SpectrumHistory } from './spectrumHistory'
import { SpectrumVisual } from './SpectrumVisual'
import type { Sculpture, visualTheme } from './visualTheme'

type Theme = ReturnType<typeof visualTheme>

// Lightweight contour drawing for browsers without WebGL2 or after context loss.
function contours(canvas: HTMLCanvasElement, { shape, base, edge }: Theme) {
  const ctx = canvas.getContext('2d')!
  return {
    draw({ time, bass, mid, beat }: Sound) {
      const w = canvas.width, h = canvas.height
      ctx.clearRect(0, 0, w, h)
      const radius = Math.min(w * .42, h * (shape === 'flower' ? .39 : .69))
      const gradient = ctx.createLinearGradient(0, 0, w, h)
      gradient.addColorStop(0, base)
      gradient.addColorStop(.58, edge)
      gradient.addColorStop(1, base)
      ctx.strokeStyle = gradient
      ctx.globalAlpha = .62
      ctx.lineWidth = Math.max(1, radius * .005)
      for (let i = 0; i < 32; i++) {
        const q = i / 31 - .5
        ctx.beginPath()
        for (let j = 0; j <= 180; j++) {
          const a = Math.PI * 2 * j / 180
          const r = 1 + bass * .08 + beat * .04
          let x = Math.cos(a) * r
          let y = .38 * Math.sin(a * 2 + Math.sin(time) * .45) + q * .42 * Math.sin(a * 3 + time)
          if (shape === 'flower') {
            const petal = r * (.74 + .23 * Math.cos(a * 8 + time + q)) - .44 * q
            x = Math.cos(a) * petal
            y = Math.sin(a) * petal
          } else if (shape === 'orbit') {
            x *= .85 + q * .35
            y = Math.sin(a) * (.25 + q * .25) + x * .32 * Math.sin(time * .4 + q)
          } else if (shape === 'sea') {
            x = j / 90 - 1
            y = (.26 + mid * .15) * Math.sin(a * 2 + q * 4 + time) * (1 - x * x) + q * .39
          }
          ctx.lineTo(w / 2 + x * radius, h / 2 + y * radius)
        }
        ctx.stroke()
      }
    },
  }
}

export function IdleVisual({ theme }: { theme: Theme }) {
  // Keep the same audio history across the 3D and 2D views, including on pause.
  const [history] = useState(() => new SpectrumHistory())
  const { shape, base, edge, paper } = theme
  if (!shape) return null
  if (shape === 'silk' || shape === 'orbit' || shape === 'flower' || shape === 'sea') {
    return <SculptureVisual theme={theme} shape={shape} history={history} />
  }
  return <SpectrumVisual mode={shape} base={base} edge={edge} paper={paper} history={history} />
}

function SculptureVisual({ theme, shape, history }: { theme: Theme; shape: Sculpture; history: SpectrumHistory }) {
  const { base, edge, paper } = theme
  const canvas = useRef<HTMLCanvasElement>(null)
  const fallback = useRef<HTMLCanvasElement>(null)
  const perf = useStore(s => s.settings.perf)
  const intensity = useStore(s => s.settings.intensity)
  const reduced = usePrefersReducedMotion()
  const strength = useRef(0)
  strength.current = reduced ? 0 : intensity

  useLayoutEffect(() => {
    const el = canvas.current!, alt = fallback.current!
    const colors = { shape, base, edge, paper }
    const eco = perf === 'eco'
    const pixels = eco ? 160000 : perf === 'balanced' ? 460000 : 1050000
    const interval = 1000 / (eco ? 20 : perf === 'balanced' ? 30 : 60)
    let scene = createSculpture(el, shape, colors, eco)
    let lines: ReturnType<typeof contours> | undefined
    let last = -Infinity
    let amount = -1
    const levels = new Float32Array(16)
    const sound: Sound = { time: 0, bass: 0, mid: 0, treble: 0, beat: 0, bands: new Float32Array(levels.length) }
    const draw = () => {
      if (scene) scene.draw(sound)
      else {
        lines ??= contours(alt, colors)
        lines.draw(sound)
      }
    }
    const resize = () => {
      const target = scene ? el : alt
      el.hidden = !scene
      alt.hidden = !!scene
      const w = target.clientWidth, h = target.clientHeight
      if (!w || !h) return
      const dpr = Math.min(2, Math.sqrt(pixels / (w * h)))
      target.width = Math.round(w * dpr)
      target.height = Math.round(h * dpr)
      draw()
    }
    const lost = (e: Event) => {
      e.preventDefault()
      scene = undefined
      resize()
    }
    const restore = () => {
      scene = createSculpture(el, shape, colors, eco)
      resize()
    }
    el.addEventListener('webglcontextlost', lost)
    el.addEventListener('webglcontextrestored', restore)
    const observer = new ResizeObserver(resize)
    observer.observe(el.parentElement!)
    const stop = engine.subscribe(({ now }) => {
      if (document.hidden || now - last < interval - 1) return
      if (amount === strength.current && (!amount || engine.audio.paused)) return
      amount = strength.current
      const dt = Math.min(.1, (now - last) / 1000)
      last = now
      sound.time = engine.mediaTime * amount
      if (amount && !engine.audio.paused) {
        history.sample(engine.freq, engine.ctx?.sampleRate ?? 44100, engine.mediaTime, dt)
      }
      bandsLog(levels, engine.freq)
      const gain = Math.min(1.25, amount)
      for (let i = 0; i < levels.length; i++) {
        const delta = levels[i] * gain - sound.bands[i]
        sound.bands[i] += delta * (1 - Math.exp(-dt * (delta > 0 ? 13 : 4)))
      }
      for (const band of ['bass', 'mid', 'treble', 'beat'] as const) {
        const target = engine[band] * gain
        const speed = band === 'beat' ? 24 : target > sound[band] ? 12 : 5
        sound[band] += (target - sound[band]) * (1 - Math.exp(-dt * speed))
      }
      if (!amount) {
        sound.bands.fill(0)
        sound.bass = sound.mid = sound.treble = sound.beat = 0
      }
      draw()
    })
    return () => {
      stop()
      observer.disconnect()
      el.removeEventListener('webglcontextlost', lost)
      el.removeEventListener('webglcontextrestored', restore)
      scene?.dispose()
    }
  }, [shape, base, edge, paper, perf, history])

  return (
    <div className={'idle-visual iv-' + shape} aria-hidden="true">
      <canvas ref={canvas} />
      <canvas ref={fallback} hidden />
    </div>
  )
}
