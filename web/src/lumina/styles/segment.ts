// Segment VFD: fixed phosphor shapes behind the glass, each either dark (its
// ghost still faintly visible, as on a real tube) or driven. Same teal
// phosphor and drive levels as the LD-80 matrix, drawn as vector segments.

export const tube = {
  ghost: '#08201c',
  legend: '#59b3a0',
  lit: '#89ffe0',
  hot: '#e0fff8',
  glow: '#3cf6d060',
}

export type Drive = 0 | 1 | 2 // ghost, lit, hot

const masks: Record<string, string> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abdeg',
  '3': 'abcdg',
  '4': 'bcfg',
  '5': 'acdfg',
  '6': 'acdefg',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg',
  O: 'abcdef',
  P: 'abefg',
  E: 'adefg',
  n: 'ceg',
  '-': 'g',
  ' ': '',
}

interface Label {
  text: string
  x: number
  y: number
  size: number
  align: CanvasTextAlign
}

/**
 * Collects one picture of the tube, then paints ghosts, lit and hot phosphor in
 * three fills. Coordinates are device pixels. Every horizontal edge and every
 * upright rectangle lands on a whole pixel, as the LD-80 matrix does, so only
 * the leaning flanks of a digit are ever antialiased.
 */
export function segments(ctx: CanvasRenderingContext2D, width: number, height: number, dpr = 1) {
  const paths: Path2D[] = [new Path2D(), new Path2D(), new Path2D()]
  const labels: Label[] = []
  let lean = 0
  let base = 0

  const poly = (drive: Drive, points: number[]) => {
    const path = paths[drive]
    for (let i = 0; i < points.length; i += 2) {
      // Lean the glyphs forward about their own baseline.
      const x = points[i] + (base - points[i + 1]) * lean
      if (i) path.lineTo(x, points[i + 1])
      else path.moveTo(x, points[i + 1])
    }
    path.closePath()
  }
  // Upright, whole-pixel rectangles: annunciators, colon dots, progress cells.
  const rect = (drive: Drive, x: number, y: number, w: number, h: number) => {
    const left = Math.round(x)
    const top = Math.round(y)
    paths[drive].rect(left, top, Math.max(1, Math.round(x + w) - left), Math.max(1, Math.round(y + h) - top))
  }

  // A horizontal or vertical bar with pointed ends, shortened by a hair gap.
  const bar = (drive: Drive, x0: number, y0: number, x1: number, y1: number, t: number) => {
    const g = Math.max(1, Math.round(t * 0.14))
    const h = t / 2
    if (y0 === y1) {
      const a = x0 + g
      const b = x1 - g
      poly(drive, [a, y0, a + h, y0 - h, b - h, y0 - h, b, y0, b - h, y0 + h, a + h, y0 + h])
    } else {
      const a = y0 + g
      const b = y1 - g
      poly(drive, [x0, a, x0 + h, a + h, x0 + h, b - h, x0, b, x0 - h, b - h, x0 - h, a + h])
    }
  }

  /** a seven-segment character in the box x, y, w, h */
  const digit = (c: string, x: number, y: number, w: number, h: number, drive: Drive = 1) => {
    const on = masks[c] ?? ''
    // Whole-pixel box and stroke: the top, middle and bottom bars then have
    // their long edges on pixel rows.
    x = Math.round(x)
    y = Math.round(y)
    w = Math.round(w)
    h = Math.round(h)
    const t = Math.max(2, Math.round(w * 0.19))
    const l = x + t / 2
    const r = x + w - t / 2
    const top = y + t / 2
    const mid = y + Math.round((h - t) / 2) + t / 2
    const bottom = y + h - t / 2
    lean = 0.09
    base = y + h
    const seg = (name: string, x0: number, y0: number, x1: number, y1: number) =>
      bar(on.includes(name) ? drive : 0, x0, y0, x1, y1, t)
    seg('a', l, top, r, top)
    seg('b', r, top, r, mid)
    seg('c', r, mid, r, bottom)
    seg('d', l, bottom, r, bottom)
    seg('e', l, mid, l, bottom)
    seg('f', l, top, l, mid)
    seg('g', l, mid, r, mid)
    lean = 0
  }

  // The dots follow the lean of the digits by a whole-pixel shift, not a shear.
  const colon = (x: number, y: number, h: number, drive: Drive) => {
    const s = Math.max(2, Math.round(h * 0.11))
    for (const at of [0.3, 0.7]) {
      const cy = Math.round(y + h * at - s / 2)
      rect(drive, Math.round(x - s / 2 + (y + h - cy - s / 2) * 0.09), cy, s, s)
    }
  }

  const label = (text: string, x: number, y: number, size: number, align: CanvasTextAlign = 'center') =>
    labels.push({ text, x: Math.round(x), y: Math.round(y), size: Math.max(6, Math.round(size)), align })

  // The control grid in front of the phosphor: one-pixel diagonals on exact
  // pixels, over the segments only. Below 2x it could only be a blur, so the
  // glass shows the bare phosphor there.
  const mesh = () => {
    if (dpr < 2) return
    const period = Math.round(4 * dpr)
    const tile = new ImageData(period, period)
    for (let y = 0; y < period; y++) {
      for (let x = 0; x < period; x++) {
        if ((x + y) % period && (x - y + period) % period) continue
        const i = (y * period + x) * 4
        tile.data.set([1, 10, 9, 48], i)
      }
    }
    const canvas = new OffscreenCanvas(period, period)
    canvas.getContext('2d')!.putImageData(tile, 0, 0)
    ctx.save()
    ctx.globalCompositeOperation = 'source-atop'
    ctx.fillStyle = ctx.createPattern(canvas, 'repeat')!
    ctx.fillRect(0, 0, width, height)
    ctx.restore()
  }

  const flush = () => {
    ctx.clearRect(0, 0, width, height)
    ctx.imageSmoothingEnabled = false
    ctx.fillStyle = tube.ghost
    ctx.fill(paths[0])
    // The halo is a separate, fainter pass: the lit cores are filled on top
    // at full drive, so their edges stay as sharp as the ghosts'.
    ctx.save()
    ctx.shadowColor = tube.glow
    ctx.shadowBlur = Math.max(2, Math.round(height * 0.03))
    ctx.fillStyle = tube.lit
    ctx.fill(paths[1])
    ctx.fillStyle = tube.hot
    ctx.fill(paths[2])
    ctx.restore()
    ctx.fillStyle = tube.lit
    ctx.fill(paths[1])
    ctx.fillStyle = tube.hot
    ctx.fill(paths[2])
    mesh()
    ctx.fillStyle = tube.legend
    ctx.textBaseline = 'middle'
    for (const { text, x, y, size, align } of labels) {
      ctx.font = `700 ${size}px Arial, Helvetica, sans-serif`
      ctx.textAlign = align
      ctx.fillText(text, x, y)
    }
  }

  return { poly, rect, digit, colon, label, flush }
}

/** size the backing store to whole device pixels of its box; returns its size in device pixels */
export function fitCanvas(view: HTMLElement, el: HTMLCanvasElement) {
  const dpr = window.devicePixelRatio
  const width = Math.round(view.clientWidth * dpr)
  const height = Math.round(view.clientHeight * dpr)
  if (el.width !== width || el.height !== height) {
    el.width = width
    el.height = height
    el.style.width = width / dpr + 'px'
    el.style.height = height / dpr + 'px'
  }
  return { width, height, dpr }
}
