// The printed sheets of an album, as they come off a scanner.
//
// Every sheet is cut the same way: straight lines from left to right separate
// its panels. A booklet cover holds two pictures (back | front), the back insert
// four (spine | back | spine outside, one inside), an OBI or a paper outer case
// three (back | spine | front).
import type { Packaging } from '../api/client'
import { clampCaseThicknessMm, clampSpineWidthMm, getCaseSpec, getCaseThicknessMm, getSpineWidthMm } from './album'
import { cropArtwork, reduceRatio } from './cropArtwork'
import { getObiDimensions, OBI_DIMENSION_LIMITS, type ObiAlbum } from './obi'

export type SheetKind = 'booklet' | 'inlay' | 'inlayInside' | 'jacket' | 'jacketInside' | 'obi' | 'slipcase' | 'page'
/** panels stored as pictures of their own are named after their asset kind */
export type SlicedPanel = 'cover' | 'booklet_back' | 'back' | 'back_inside' | 'spine' | 'spine_right'
export type PanelId = SlicedPanel | 'flap_back' | 'flap_spine' | 'flap_front' | 'page' | 'page_left' | 'page_right'

export interface Panel {
  id: PanelId
  /** usual width; with `flex` it takes up what the other panels leave of the scan */
  mm: number
  flex?: boolean
  /** widest believable width of a flexible panel */
  maxMm?: number
}

export interface Sheet {
  kind: SheetKind
  heightMm: number
  /** ways the sheet may have been scanned, the complete one first */
  layouts: Panel[][]
  /** stored as one picture plus its fold positions, not panel by panel */
  whole?: boolean
}

/** board thickness of the paper outer case, with the play around the case in it */
export const SLIPCASE_WALL_MM = 0.8

export function getSheet(kind: SheetKind, album: ObiAlbum): Sheet {
  const spec = getCaseSpec(album)
  const spineMm = getSpineWidthMm(album)
  const spine = (id: PanelId, mm = spineMm): Panel => ({ id, mm, flex: true, maxMm: Math.max(16, mm * 2.5) })
  const [coverMm] = spec.coverAspect
  const [backMm] = spec.backAspect
  switch (kind) {
    case 'booklet': {
      const [back, cover]: Panel[] = [{ id: 'booklet_back', mm: 120 }, { id: 'cover', mm: 120 }]
      return { kind, heightMm: 120, layouts: [[back, cover], [cover], [back]] }
    }
    case 'inlay': {
      const back: Panel = { id: 'back', mm: backMm }
      return { kind, heightMm: spec.spineHeightMm, layouts: [[spine('spine'), back, spine('spine_right')], [back]] }
    }
    case 'inlayInside':
      return { kind, heightMm: spec.spineHeightMm, layouts: [[{ id: 'back_inside', mm: backMm }]] }
    case 'jacket': {
      const [back, cover]: Panel[] = [{ id: 'back', mm: backMm }, { id: 'cover', mm: coverMm }]
      return { kind, heightMm: spec.heightMm, layouts: [[back, spine('spine'), cover], [cover], [back]] }
    }
    case 'jacketInside': {
      const [left, right]: Panel[] = [{ id: 'booklet_back', mm: coverMm }, { id: 'back_inside', mm: backMm }]
      return { kind, heightMm: spec.heightMm, layouts: [[left, right], [left], [right]] }
    }
    case 'obi': {
      const obi = getObiDimensions(album)
      return {
        kind,
        heightMm: obi.heightMm,
        whole: true,
        layouts: [
          [
            { id: 'flap_back', mm: obi.backWidthMm, flex: true, maxMm: OBI_DIMENSION_LIMITS.backWidthMm.max },
            { id: 'flap_spine', mm: obi.spineWidthMm },
            { id: 'flap_front', mm: obi.frontWidthMm, flex: true, maxMm: OBI_DIMENSION_LIMITS.frontWidthMm.max },
          ],
        ],
      }
    }
    case 'slipcase': {
      const sideMm = spec.widthMm + SLIPCASE_WALL_MM
      return {
        kind,
        heightMm: spec.heightMm + SLIPCASE_WALL_MM * 2,
        whole: true,
        layouts: [
          [
            { id: 'flap_back', mm: sideMm },
            spine('flap_spine', getCaseThicknessMm(album) + SLIPCASE_WALL_MM * 2),
            { id: 'flap_front', mm: sideMm },
          ],
        ],
      }
    }
    case 'page':
      return {
        kind,
        heightMm: 120,
        layouts: [[{ id: 'page_left', mm: 120 }, { id: 'page_right', mm: 120 }], [{ id: 'page', mm: 120 }]],
      }
  }
}

export const layoutWidthMm = (layout: Panel[]) => layout.reduce((sum, p) => sum + p.mm, 0)

/** The layout whose usual proportions are closest to the scan's. */
export function guessLayout(sheet: Sheet, aspect: number): number {
  const off = sheet.layouts.map((l) => Math.abs(Math.log(aspect / (layoutWidthMm(l) / sheet.heightMm))))
  return off.indexOf(Math.min(...off))
}

/**
 * Where the panels of a sheet of this shape probably meet: n panels give n + 1
 * lines, as fractions of its width, from 0 to 1.
 */
export function estimateLines(layout: Panel[], aspect: number, heightMm: number): number[] {
  const flexMm = layoutWidthMm(layout.filter((p) => p.flex))
  const rest = aspect * heightMm - (layoutWidthMm(layout) - flexMm)
  const widths = layout.map((p) =>
    p.flex && rest >= 2 * layout.filter((x) => x.flex).length ? Math.min(p.maxMm ?? Infinity, Math.max(2, (rest * p.mm) / flexMm)) : p.mm,
  )
  const total = widths.reduce((a, b) => a + b, 0)
  let x = 0
  return [0, ...widths.map((w, i) => (i === widths.length - 1 ? 1 : (x += w) / total))]
}

/** First guess for a fresh scan; the folded strips around the inside of a back insert are left out. */
export function initialLines(sheet: Sheet, layout: number, aspect: number, album: ObiAlbum): number[] {
  if (sheet.kind === 'inlayInside') {
    const outside = getSheet('inlay', album)
    if (guessLayout(outside, aspect) === 0) return estimateLines(outside.layouts[0], aspect, outside.heightMm).slice(1, 3)
  }
  return estimateLines(sheet.layouts[layout], aspect, sheet.heightMm)
}

/** Drag line i to x; lines never cross and every panel keeps a sliver of width. */
export function moveLine(lines: number[], i: number, x: number, gap = 0.008): number[] {
  const min = i === 0 ? 0 : lines[i - 1] + gap
  const max = i === lines.length - 1 ? 1 : lines[i + 1] - gap
  return lines.map((v, j) => (j === i ? Math.max(min, Math.min(max, x)) : v))
}

export interface SheetCut {
  layout: Panel[]
  /** one picture per panel (empty for a sheet kept whole) */
  parts: string[]
  /** the sheet in one piece, when it is kept whole */
  whole?: string
  /** panel widths as fractions of the trimmed sheet; they add up to 1 */
  shares: number[]
  widthsMm: number[]
  heightMm: number
}

export interface CutFrame {
  /** fractions of the rotated picture's bounding box */
  lines: number[]
  top: number
  bottom: number
  rotation: number
}

export function measurePanels(lines: number[], framePx: { width: number; height: number }, heightMm: number): number[] {
  return lines.slice(1).map((x, i) => (((x - lines[i]) * framePx.width) / Math.max(1, framePx.height)) * heightMm)
}

export function cutSheet(
  image: HTMLImageElement,
  bounds: { width: number; height: number },
  { lines, top, bottom, rotation }: CutFrame,
  sheet: Sheet,
  layout: Panel[],
  heightMm: number,
): SheetCut {
  const y = top * bounds.height
  const height = (bottom - top) * bounds.height
  const cut = (from: number, to: number, maxPx?: number) => {
    const width = (to - from) * bounds.width
    return cropArtwork(image, { x: from * bounds.width, y, width, height }, reduceRatio(width, height), rotation, maxPx)
  }
  const [first, last] = [lines[0], lines[lines.length - 1]]
  return {
    layout,
    parts: sheet.whole ? [] : layout.map((_, i) => cut(lines[i], lines[i + 1])),
    // three panels in one picture: keep as much detail as in separate ones
    whole: sheet.whole ? cut(first, last, 4096) : undefined,
    shares: lines.slice(1).map((x, i) => (x - lines[i]) / (last - first)),
    widthsMm: measurePanels(lines, { width: bounds.width, height }, heightMm),
    heightMm,
  }
}

const round1 = (v: number) => Math.round(v * 10) / 10

/** The packaging settings that follow from where the folds of a sheet are. */
export function sheetPackaging(kind: SheetKind, cut: SheetCut, album: ObiAlbum): Packaging {
  const mm = cut.widthsMm
  if (mm.length !== 3) return {}
  if (kind === 'inlay') {
    const spineWidthMm = clampSpineWidthMm((mm[0] + mm[2]) / 2)
    // a spine wider than the case needs a thicker case
    return { spineWidthMm, ...(spineWidthMm > getCaseThicknessMm(album) ? { caseThicknessMm: clampCaseThicknessMm(spineWidthMm) } : {}) }
  }
  if (kind === 'jacket') {
    const spineWidthMm = clampSpineWidthMm(mm[1])
    return { spineWidthMm, caseThicknessMm: clampCaseThicknessMm(spineWidthMm) }
  }
  if (kind === 'obi') {
    const fit = (key: keyof typeof OBI_DIMENSION_LIMITS, v: number) =>
      round1(Math.max(OBI_DIMENSION_LIMITS[key].min, Math.min(OBI_DIMENSION_LIMITS[key].max, v)))
    return {
      obiDimensions: {
        backWidthMm: fit('backWidthMm', mm[0]),
        spineWidthMm: fit('spineWidthMm', mm[1]),
        frontWidthMm: fit('frontWidthMm', mm[2]),
        heightMm: fit('heightMm', cut.heightMm),
      },
    }
  }
  if (kind === 'slipcase') return { slipcaseFolds: [cut.shares[0], cut.shares[0] + cut.shares[1]] }
  return {}
}

/** CSS background that shows only the part of a picture between two fractions of its width. */
export function panelBackground(url: string, from: number, to: number) {
  const width = Math.max(0.001, to - from)
  return {
    backgroundImage: `url("${url}")`,
    backgroundSize: `${100 / width}% 100%`,
    backgroundPosition: `${width >= 1 ? 0 : (from / (1 - width)) * 100}% 0`,
    backgroundRepeat: 'no-repeat',
  }
}

/** Put separately stored panels back side by side, so the folds can be moved again. */
export async function joinPanels(urls: string[]): Promise<{ source: string; lines: number[] }> {
  const images = await Promise.all(
    urls.map(async (url) => {
      const image = new Image()
      image.src = url
      await image.decode()
      return image
    }),
  )
  const height = Math.max(...images.map((i) => i.naturalHeight))
  const widths = images.map((i) => Math.max(1, Math.round((i.naturalWidth * height) / i.naturalHeight)))
  const total = widths.reduce((a, b) => a + b, 0)
  const canvas = document.createElement('canvas')
  canvas.width = total
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable.')
  const lines = [0]
  let x = 0
  images.forEach((image, i) => {
    context.drawImage(image, x, 0, widths[i], height)
    x += widths[i]
    lines.push(x / total)
  })
  return { source: canvas.toDataURL('image/png'), lines }
}
