import { useEffect, useRef } from 'react'
import { engine } from '../core/engine'
import { bandsLog } from './Spectrum'

interface Props {
  /** colours from quiet to loud */
  colors: string[]
  rows?: number
  /** scroll speed in CSS px per second */
  speed?: number
  className?: string
}

function parse(c: string): [number, number, number] {
  const m = c.trim().match(/^#?([0-9a-f]{6})$/i)
  if (m) {
    const n = parseInt(m[1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  const r = c.match(/\d+(\.\d+)?/g)
  return r && r.length >= 3 ? [+r[0], +r[1], +r[2]] : [255, 255, 255]
}

/** 256-entry colour ramp: transparent → colors[0] → … → colors[n-1] */
function ramp(colors: string[]): string[] {
  const stops = colors.map(parse)
  const out: string[] = []
  for (let i = 0; i < 256; i++) {
    const v = i / 255
    const x = v * (stops.length - 1)
    const a = stops[Math.floor(x)]
    const b = stops[Math.min(stops.length - 1, Math.floor(x) + 1)]
    const f = x - Math.floor(x)
    const ch = (k: number) => Math.round(a[k] + (b[k] - a[k]) * f)
    out.push(`rgba(${ch(0)},${ch(1)},${ch(2)},${Math.min(1, v * 2.2).toFixed(3)})`)
  }
  return out
}

/** Scrolling spectrogram (time → right, low frequencies at the bottom). */
export function Spectrogram({ colors, rows = 96, speed = 90, className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const lut = useRef<string[]>(ramp(colors))
  const key = colors.join()
  useEffect(() => {
    lut.current = ramp(colors)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => {
    const cv = ref.current!
    const g = cv.getContext('2d')!
    const bands = new Float32Array(rows)
    let carry = 0
    return engine.subscribe((f) => {
      const dpr = Math.min(2, devicePixelRatio)
      const W = Math.round(cv.clientWidth * dpr)
      const H = Math.round(cv.clientHeight * dpr)
      if (!W || !H) return
      if (cv.width !== W || cv.height !== H) {
        cv.width = W
        cv.height = H
      }
      if (engine.audio.paused) return // freeze while paused
      carry += f.dt * speed * dpr
      const step = Math.floor(carry)
      if (step < 1) return
      carry -= step
      g.globalCompositeOperation = 'copy'
      g.drawImage(cv, -step, 0)
      g.globalCompositeOperation = 'source-over'
      bandsLog(bands, engine.freq)
      const rh = H / rows
      for (let i = 0; i < rows; i++) {
        g.fillStyle = lut.current[Math.min(255, Math.round(bands[i] * 255))]
        g.fillRect(W - step, H - (i + 1) * rh, step, Math.ceil(rh))
      }
    })
  }, [rows, speed])

  return <canvas ref={ref} className={'spectrogram ' + (className ?? '')} />
}
