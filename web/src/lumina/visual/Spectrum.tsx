import { useEffect, useRef } from 'react'
import { engine } from '../core/engine'

export type SpectrumVariant = 'bars' | 'mirror' | 'radial' | 'wave' | 'dots' | 'neon'

interface Props {
  variant?: SpectrumVariant
  bars?: number
  color?: string
  color2?: string
  className?: string
  style?: React.CSSProperties
  gain?: number
  /** radial: inner radius fraction */
  inner?: number
}

/** log-spaced band magnitudes 0..1 */
export function bandsLog(out: Float32Array, freq: Uint8Array, minBin = 2) {
  const n = out.length
  const max = freq.length * 0.72
  for (let i = 0; i < n; i++) {
    const a = Math.floor(minBin * Math.pow(max / minBin, i / n))
    const b = Math.max(a + 1, Math.floor(minBin * Math.pow(max / minBin, (i + 1) / n)))
    let s = 0
    for (let k = a; k < b; k++) s = Math.max(s, freq[k])
    // tilt so highs are visible
    out[i] = Math.min(1, (s / 255) * (0.8 + (i / n) * 0.6))
  }
}

export function Spectrum({
  variant = 'bars',
  bars = 64,
  color = '#fff',
  color2,
  className,
  style,
  gain = 1,
  inner = 0.6,
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const P = useRef({ variant, bars, color, color2, gain, inner })
  P.current = { variant, bars, color, color2, gain, inner }

  useEffect(() => {
    const cv = ref.current!
    const g = cv.getContext('2d')!
    let vals = new Float32Array(bars)
    let peaks = new Float32Array(bars)
    let cur = new Float32Array(bars)
    return engine.subscribe((f) => {
      const { variant, bars, color, color2, gain, inner } = P.current
      if (vals.length !== bars) {
        vals = new Float32Array(bars)
        peaks = new Float32Array(bars)
        cur = new Float32Array(bars)
      }
      const dpr = Math.min(2, devicePixelRatio)
      const W = Math.round(cv.clientWidth * dpr)
      const H = Math.round(cv.clientHeight * dpr)
      if (!W || !H) return
      if (cv.width !== W || cv.height !== H) {
        cv.width = W
        cv.height = H
      }
      g.clearRect(0, 0, W, H)
      bandsLog(vals, engine.freq)
      const k = 1 - Math.exp(-f.dt * 22)
      for (let i = 0; i < bars; i++) {
        cur[i] += (vals[i] * gain - cur[i]) * k
        peaks[i] = Math.max(cur[i], peaks[i] - f.dt * 0.5)
      }
      const grad = g.createLinearGradient(0, H, 0, 0)
      grad.addColorStop(0, color)
      grad.addColorStop(1, color2 ?? color)
      g.fillStyle = grad
      g.strokeStyle = grad
      if (variant === 'bars' || variant === 'neon') {
        const bw = W / bars
        if (variant === 'neon') {
          g.shadowColor = color2 ?? color
          g.shadowBlur = 12 * dpr
        }
        for (let i = 0; i < bars; i++) {
          const h = Math.max(2 * dpr, cur[i] * H)
          g.fillRect(i * bw + bw * 0.18, H - h, bw * 0.64, h)
          if (variant === 'neon') g.fillRect(i * bw + bw * 0.18, H - peaks[i] * H - 3 * dpr, bw * 0.64, 2 * dpr)
        }
        g.shadowBlur = 0
      } else if (variant === 'mirror') {
        const bw = W / bars
        for (let i = 0; i < bars; i++) {
          const h = Math.max(1.5 * dpr, cur[i] * H * 0.5)
          const r = Math.min(bw * 0.3, h)
          g.beginPath()
          g.roundRect(i * bw + bw * 0.2, H / 2 - h, bw * 0.6, h * 2, r)
          g.fill()
        }
      } else if (variant === 'dots') {
        const bw = W / bars
        const rows = 14
        const ch = H / rows
        for (let i = 0; i < bars; i++) {
          const lit = Math.round(cur[i] * rows)
          for (let r = 0; r < lit; r++) {
            g.globalAlpha = 0.35 + (r / rows) * 0.65
            g.fillRect(i * bw + bw * 0.15, H - (r + 1) * ch + ch * 0.2, bw * 0.7, ch * 0.6)
          }
        }
        g.globalAlpha = 1
      } else if (variant === 'radial') {
        const cx = W / 2
        const cy = H / 2
        const R = Math.min(W, H) / 2
        const r0 = R * inner
        g.lineCap = 'round'
        g.lineWidth = Math.max(1.5 * dpr, ((Math.PI * 2 * r0) / bars) * 0.45)
        g.beginPath()
        for (let i = 0; i < bars; i++) {
          const a = (i / bars) * Math.PI * 2 - Math.PI / 2
          const len = 2 * dpr + cur[i] * (R - r0)
          g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0)
          g.lineTo(cx + Math.cos(a) * (r0 + len), cy + Math.sin(a) * (r0 + len))
        }
        g.stroke()
      } else if (variant === 'wave') {
        const w = engine.wave
        g.lineWidth = 2 * dpr
        g.beginPath()
        const step = Math.max(1, Math.floor(w.length / W))
        for (let x = 0, i = 0; i < w.length; i += step, x++) {
          const y = H / 2 + ((w[i] - 128) / 128) * H * 0.45 * gain
          const px = (i / w.length) * W
          if (x === 0) g.moveTo(px, y)
          else g.lineTo(px, y)
        }
        g.stroke()
      }
    })
  }, [bars])

  return <canvas ref={ref} className={'spectrum ' + (className ?? '')} style={style} />
}
