import { hexToRgb, mix, withAlpha } from '../core/color'
import type { SpectrumMode } from '../core/store'
import { BANDS, FRAMES, type SpectrumHistory } from './spectrumHistory'

interface Colors { base: string; edge: string; paper: boolean }

const labels = ['63', '125', '250', '500', '1k', '2k', '4k', '8k', '16k']
const tau = 2 * Math.PI

// Draw in CSS pixels, centred on the available lyric slot. On paper use
// saturated ink instead of brightening the highlights towards white.
export function spectrumPainter(ctx: CanvasRenderingContext2D, { base, edge, paper }: Colors) {
  const ink = paper ? mix(base, '#4c1f16', .52) : mix(edge, '#ffffff', .8)
  const accent = paper ? base : mix(base, '#ffffff', .27)
  const glint = paper ? mix(edge, '#632613', .15) : mix(edge, '#ffffff', .38)
  const guide = withAlpha(ink, paper ? .17 : .14)
  const faint = withAlpha(ink, .075)
  const text = withAlpha(ink, .73)

  function stroke(color: string | CanvasGradient, width = 1) {
    ctx.lineWidth = width
    ctx.strokeStyle = color
    ctx.stroke()
  }

  function scale(w: number, y: number) {
    ctx.textAlign = 'center'
    ctx.fillStyle = text
    const stride = w < 340 ? 2 : 1
    for (let i = 0; i < labels.length; i += stride) {
      ctx.fillText(labels[i], (i / 8 - .5) * w, y)
    }
  }

  function columns(data: SpectrumHistory, w: number, h: number, mirror: boolean) {
    const group = w < 340 ? 3 : !mirror || w < 560 ? 2 : 1
    const pitch = w * group / BANDS
    const width = pitch * (mirror ? .58 : .79)
    const rows = Math.max(8, Math.min(32, Math.floor(h / 7)))
    const cell = h / rows
    const paint = ctx.createLinearGradient(0, h / 2, 0, -h / 2)
    paint.addColorStop(0, mirror ? accent : base)
    paint.addColorStop(.5, mirror ? ink : accent)
    paint.addColorStop(.84, glint)
    paint.addColorStop(1, ink)

    for (let i = 0; i < BANDS; i += group) {
      let value = 0, peak = 0
      for (let j = i; j < i + group; j++) {
        value = Math.max(value, data.levels[j])
        peak = Math.max(peak, data.peaks[j])
      }
      const x = i / BANDS * w - w / 2 + (pitch - width) / 2
      if (mirror) {
        const size = Math.max(width, value * h)
        ctx.beginPath()
        ctx.roundRect(x, -size / 2, width, size, width / 2)
        ctx.fillStyle = paint
        ctx.fill()
      } else {
        const lit = Math.round(value * rows)
        for (let j = 0; j < rows; j++) {
          ctx.fillStyle = j < lit ? paint : faint
          ctx.fillRect(x, h / 2 - (j + 1) * cell, width, cell * .72)
        }
        if (peak > .01) {
          ctx.fillStyle = ink
          ctx.fillRect(x, h / 2 - Math.round(peak * rows) * cell - cell, width, cell * .52)
        }
      }
    }
    if (!mirror && h > 80) scale(w, h / 2 + 15)
  }

  function radial(data: SpectrumHistory, r: number) {
    const inner = r * .49
    const paint = ctx.createRadialGradient(0, 0, inner, 0, 0, r)
    paint.addColorStop(0, accent)
    paint.addColorStop(.65, glint)
    paint.addColorStop(1, ink)
    const glow = ctx.createRadialGradient(0, 0, 0, 0, 0, r)
    glow.addColorStop(0, withAlpha(base, .02))
    glow.addColorStop(.5, withAlpha(base, paper ? .08 : .22))
    glow.addColorStop(1, withAlpha(base, 0))
    ctx.fillStyle = glow
    ctx.fillRect(-r, -r, 2 * r, 2 * r)
    const spoke = (a: number, from: number, to: number) => {
      const x = Math.sin(a), y = Math.cos(a)
      ctx.moveTo(x * from, y * from)
      ctx.lineTo(x * to, y * to)
    }
    ctx.beginPath()
    for (let i = 0; i < 3; i++) {
      const radius = inner * (.79 + i * .07)
      ctx.moveTo(radius, 0)
      ctx.arc(0, 0, radius, 0, tau)
    }
    for (let i = 0; i < 120; i++) spoke(tau * i / 120, r * (i % 5 ? .987 : .96), r)
    stroke(guide)
    ctx.lineCap = 'round'
    // Low frequencies meet at six o'clock. Both sides climb towards treble.
    for (const peak of [false, true]) {
      ctx.beginPath()
      for (let i = 0; i < BANDS; i++) {
        const a = (i + .5) * Math.PI / BANDS
        const value = peak ? data.peaks[i] : data.levels[i]
        if (peak && value < .02) continue
        const end = inner + r * (.018 + .41 * value)
        const from = peak ? end + .023 * r : inner
        const to = peak ? from + .009 * r : end
        spoke(a, from, to)
        spoke(-a, from, to)
      }
      stroke(peak ? ink : paint, Math.max(.8, r * (peak ? .009 : .011)))
    }
  }

  const mist = Array.from({ length: 31 }, (_, i) => mix(glint, accent, i / 30))
  function ridges(data: SpectrumHistory, w: number, h: number) {
    const fill = ctx.createLinearGradient(0, -h / 2, 0, h / 2)
    fill.addColorStop(0, withAlpha(glint, .55))
    fill.addColorStop(1, withAlpha(base, .03))
    ctx.lineJoin = 'round'
    const fade = ctx.createLinearGradient(-w / 2, 0, w / 2, 0)
    fade.addColorStop(0, 'transparent')
    fade.addColorStop(.09, ink)
    fade.addColorStop(.91, ink)
    fade.addColorStop(1, 'transparent')
    for (let age = 120; age >= 0; age -= 4) {
      const z = age / 120
      const reach = w * (1 - .39 * z)
      const floor = h * (.45 - .59 * z)
      const amp = h * (.49 - .17 * z)
      ctx.beginPath()
      let y = floor
      const dx = reach / BANDS
      for (let i = 0; i < BANDS; i++) {
        const level = age === 0 ? data.levels[i] : age < data.count ? data.rows[age * BANDS + i] / 255 : 0
        const x = (i + .5) * dx - reach / 2
        const next = floor - amp * level
        if (i === 0) ctx.moveTo(x, next)
        else ctx.quadraticCurveTo(x - dx, y, x - dx / 2, (y + next) / 2)
        y = next
      }
      if (age === 0) {
        stroke(fade, 1.9)
        ctx.lineTo(reach / 2, floor)
        ctx.lineTo(-reach / 2, floor)
        ctx.fillStyle = fill
        ctx.fill()
      } else {
        ctx.globalAlpha = age < data.count ? .12 + .63 * (1 - z) : .06
        stroke(mist[age / 4], 1.2)
        ctx.globalAlpha = 1
      }
    }
  }

  // One offscreen pixel per time/frequency cell. Only create this texture
  // when the scrolling spectrogram is selected.
  let heat: ReturnType<typeof heatmap> | undefined
  function heatmap() {
    const bitmap = document.createElement('canvas')
    bitmap.width = FRAMES
    bitmap.height = BANDS
    const g = bitmap.getContext('2d')!
    const pixels = g.createImageData(FRAMES, BANDS)
    const ramp = new Uint8ClampedArray(256 * 4)
    for (let i = 0; i < 256; i++) {
      const t = i / 255
      const rgb = hexToRgb(t < .6 ? mix(base, glint, t / .6) : mix(glint, ink, (t - .6) / .4))
      ramp.set([...rgb, Math.min(255, i * 1.6)], i * 4)
    }
    return { bitmap, g, pixels, ramp }
  }

  function spectrogram(data: SpectrumHistory, w: number, h: number) {
    const { bitmap, g, pixels, ramp } = heat ??= heatmap()
    const map = pixels.data
    map.fill(0)
    for (let t = 0; t < data.count; t++) {
      for (let i = 0; i < BANDS; i++) {
        const pixel = ((BANDS - i) * FRAMES - t - 1) * 4
        const source = data.rows[t * BANDS + i] * 4
        for (let c = 0; c < 4; c++) map[pixel + c] = ramp[source + c]
      }
    }
    g.putImageData(pixels, 0, 0)
    const left = -.45 * w, right = .41 * w
    ctx.drawImage(bitmap, left, -h / 2, right - left, h)
    ctx.beginPath()
    ctx.textAlign = 'right'
    ctx.fillStyle = text
    for (let i = 0; i <= 8; i += h < 180 ? 2 : 1) {
      const y = h * (.5 - i / 8)
      ctx.moveTo(left, y)
      ctx.lineTo(right, y)
      if (h > 72) ctx.fillText(labels[i], left - 8, y)
    }
    for (let i = 0; i <= 6; i++) {
      const x = left + i / 6 * (right - left)
      ctx.moveTo(x, -h / 2)
      ctx.lineTo(x, h / 2)
    }
    stroke(guide)
    ctx.beginPath()
    for (let i = 0; i < BANDS; i++) {
      const y = h * (.5 - (i + .5) / BANDS)
      ctx.moveTo(right + 3, y)
      ctx.lineTo(right + 4 + data.levels[i] * w * .078, y)
    }
    stroke(ink, Math.max(1, h / BANDS * .68))
  }

  return (mode: SpectrumMode, data: SpectrumHistory, width: number, height: number) => {
    ctx.clearRect(0, 0, width, height)
    ctx.save()
    ctx.translate(width / 2, height / 2)
    const w = Math.min(width * .89, height * 3.5)
    const h = Math.min(height * .78, w * .43)
    ctx.font = '500 ' + (w < 400 ? 9 : 11) + 'px ui-monospace, monospace'
    ctx.textBaseline = 'middle'
    switch (mode) {
      case 'radial': radial(data, Math.min(width, height) * .445); break
      case 'mirror': columns(data, w, h, true); break
      case 'bars': columns(data, w, h, false); break
      case 'ridges': ridges(data, w, h * 1.15); break
      case 'spectrogram': spectrogram(data, w, h); break
    }
    ctx.restore()
  }
}
