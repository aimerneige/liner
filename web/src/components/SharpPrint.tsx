import { createContext, useContext, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { pictureBlobs } from '../lib/caseOriginals'

/**
 * Browsers draw the parts of a 3D scene at the size they are laid out in and
 * stretch that: zoomed in on, a print is blurred however good its picture is.
 * Laying the whole case out larger, or scaling it from outside the scene, takes
 * more graphics memory than Chrome allows a page, and parts of it vanish while
 * it is zoomed. So only the prints are sharpened: over each is a bitmap as large
 * as it is seen, replaced in one go once a better one is ready.
 */

/** front: on the closed case; cover: its front panel, which an open lid turns away; inside: within the open case */
export type PrintSide = 'front' | 'cover' | 'back' | 'inside'

interface CloseUp {
  /** times as large as laid out */
  scale: number
  /** the sides turned to the viewer */
  seen: string[]
}

export const CloseUpContext = createContext<CloseUp | null>(null)

const SCALES = [1, 1.5, 2, 3, 4]
/** longest side of a bitmap: 64 MB of graphics memory */
const MAX_SIDE = 4096

/** How closely a case is looked at, once it rests: drawing anew while it moves would make it stutter. */
export function useCloseUp(scale: number, sides: PrintSide[], moving: boolean): CloseUp | null {
  const wanted = scale ? [SCALES.find((n) => n >= scale) ?? SCALES[SCALES.length - 1], ...sides].join(' ') : ''
  const [settled, setSettled] = useState('')
  useEffect(() => {
    if (wanted === settled || (moving && settled)) return
    // the first one waits until the case has come to its place
    const timer = setTimeout(() => setSettled(wanted), settled ? 250 : 700)
    return () => clearTimeout(timer)
  }, [wanted, settled, moving])
  return useMemo(() => {
    if (!settled) return null
    const [n, ...seen] = settled.split(' ')
    return { scale: Number(n), seen }
  }, [settled])
}

/** One bitmap at a time, so that several prints do not hold up the same frame. */
let turn: Promise<unknown> = Promise.resolve()

interface Part {
  src: string
  /** between two fractions of its width */
  from: number
  to: number
  /** stretched over the print rather than cut to its shape */
  fill: boolean
}

/** A picture as a print of `width` by `height` pixels shows it, no larger than it is; a drawing at any size. */
async function bitmapOf({ src, from, to, fill }: Part, width: number, height: number, drawn: string) {
  const img = new Image()
  img.src = src
  const drawing = src.startsWith('data:')
  if (drawing) await img.decode()
  else if (!img.complete) await new Promise((done, failed) => ((img.onload = done), (img.onerror = failed)))
  let [x, y, w, h] = [img.naturalWidth * from, 0, img.naturalWidth * (to - from), img.naturalHeight]
  if (!w || !h || !width || !height) throw new Error('no size')
  if (!fill) {
    // as object-fit: cover
    const shown = Math.min(w / width, h / height)
    ;[x, y] = [x + (w - width * shown) / 2, (h - height * shown) / 2]
    ;[w, h] = [width * shown, height * shown]
  }
  const k = Math.min(drawing ? Infinity : 1, Math.max(width / w, height / h), MAX_SIDE / Math.max(w, h))
  const [resizeWidth, resizeHeight] = [w * k, h * k].map((n) => Math.max(1, Math.round(n)))
  const key = [resizeWidth, resizeHeight, x, y, src].join(' ')
  if (key === drawn) return
  if (drawing) {
    const canvas = document.createElement('canvas')
    canvas.width = resizeWidth
    canvas.height = resizeHeight
    canvas.getContext('2d')!.drawImage(img, x, y, w, h, 0, 0, resizeWidth, resizeHeight)
    return { key, bitmap: await createImageBitmap(canvas) }
  }
  const blob = pictureBlobs.get(src) ?? (await (await fetch(src)).blob())
  return { key, bitmap: await createImageBitmap(blob, x, y, w, h, { resizeWidth, resizeHeight, resizeQuality: 'high' }) }
}

/**
 * A sharp bitmap over a printed part, put in the same place by the same class.
 * It is beside that part rather than in it: what is inside a flat element, or
 * one that is clipped, is first drawn together at the size of that element.
 * Nothing where the case is not looked at closely; until the bitmap is drawn,
 * the part under it shows.
 */
export function SharpPrint({ src, side, part = WHOLE, fill = false, className, style }: {
  src: string
  side: PrintSide
  part?: readonly [number, number]
  fill?: boolean
  className: string
  style?: CSSProperties
}) {
  const closeUp = useContext(CloseUpContext)
  const box = useRef<HTMLDivElement>(null)
  const drawn = useRef('')
  const seen = !!closeUp?.seen.includes(side)
  const scale = !closeUp ? 0 : seen ? closeUp.scale : Math.min(closeUp.scale, 2)
  const [from, to] = part
  useEffect(() => {
    if (!scale || typeof createImageBitmap !== 'function') {
      // the canvas is gone, and with it what was drawn
      drawn.current = ''
      return
    }
    let live = true
    const draw = async () => {
      const print = box.current
      const canvas = print?.querySelector('canvas')
      if (!live || !canvas) return
      const [w, h, dpr] = [print!.offsetWidth, print!.offsetHeight, window.devicePixelRatio || 1]
      try {
        const next = await bitmapOf({ src, from, to, fill }, w * scale * dpr, h * scale * dpr, drawn.current)
        if (!next) return
        const { bitmap, key } = next
        if (!live) return bitmap.close()
        const [width, height] = [bitmap.width, bitmap.height]
        // All in one go, so that it is never blank. It is laid out with all its
        // pixels and scaled back down, or the browser would draw it small.
        canvas.width = width
        canvas.height = height
        canvas.getContext('bitmaprenderer')!.transferFromImageBitmap(bitmap)
        canvas.style.width = `${width / dpr}px`
        canvas.style.height = `${height / dpr}px`
        canvas.style.transform = `scale(${(w * dpr) / width}, ${(h * dpr) / height})`
        print!.style.visibility = 'visible'
        drawn.current = key
      } catch {
        // the print itself is still there
        if (live) print!.style.visibility = 'hidden'
        drawn.current = ''
      }
    }
    // what faces the viewer comes first
    const timer = setTimeout(() => (turn = turn.then(draw)), seen ? 0 : 500)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [src, from, to, fill, scale, seen])
  return (
    closeUp && (
      <div ref={box} className={'sharp-print ' + className} style={{ ...style, visibility: 'hidden' }} aria-hidden="true">
        <canvas />
      </div>
    )
  )
}

const WHOLE = [0, 1] as const
