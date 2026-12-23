// The printed sheets of an album, as they come off a scanner.
//
// Every sheet is cut the same way: straight lines from left to right separate
// its panels. A booklet cover holds two pictures (back | front), each side of
// the back insert three (spine | back | spine), an OBI or a paper outer case
// three (back | spine | front). A scan may also hold just one of the panels.
import type { Packaging } from '../api/client'
import { clampCaseThicknessMm, clampSpineWidthMm, getCaseSpec, getCaseThicknessMm, getSpineWidthMm } from './album'
import { getObiDimensions, OBI_DIMENSION_LIMITS, type ObiAlbum } from './obi'
import { standUp, type PictureCut } from './pictureCut'

export type SheetKind = 'booklet' | 'inlay' | 'inlayInside' | 'jacket' | 'jacketInside' | 'obi' | 'slipcase' | 'slipcaseTop' | 'slipcaseBottom' | 'page' | 'extra'
/** panels stored as pictures of their own are named after their asset kind */
export type SlicedPanel = 'front' | 'booklet_back' | 'back' | 'back_inside' | 'spine' | 'spine_right' | 'spine_inside' | 'spine_right_inside' | 'slipcase_top' | 'slipcase_bottom'
export type PanelId = SlicedPanel | 'flap_back' | 'flap_spine' | 'flap_front' | 'page' | 'page_left' | 'page_right' | 'page_top' | 'page_bottom'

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
  /**
   * how it is laid out when scanned with its panels one above the other (a
   * booklet that opens top to bottom), first panel on top; none: never so
   */
  stackedLayouts?: Panel[][]
}

/** what a panel is called when the panels lie one above the other */
export const stackedPanel = (id: PanelId): PanelId => (id === 'page_left' ? 'page_top' : id === 'page_right' ? 'page_bottom' : id)

/** board thickness of the paper outer case, with the play around the case in it */
export const SLIPCASE_WALL_MM = 0.8

/** Asset IDs follow the flat scan. Viewed from the front of a plastic
 * case, the hinge is the right fold of the outward-facing back insert.
 * A paper jacket has just one spine between its back and front. */
export function outerSpinePanel(hasPlasticShell: boolean, side: 'left' | 'right') {
  return hasPlasticShell && side === 'left' ? 'spine_right' : 'spine'
}

export function getSheet(kind: SheetKind, album: ObiAlbum): Sheet {
  const spec = getCaseSpec(album)
  const spineMm = getSpineWidthMm(album)
  const spine = (id: PanelId, mm = spineMm): Panel => ({ id, mm, flex: true, maxMm: Math.max(16, mm * 2.5) })
  const [coverMm] = spec.coverAspect
  const [backMm] = spec.backAspect
  switch (kind) {
    case 'booklet': {
      const [back, front]: Panel[] = [{ id: 'booklet_back', mm: 120 }, { id: 'front', mm: 120 }]
      // Unfolded top to bottom (creased along the bottom of the cover) its
      // outside has the front above the back.
      return { kind, heightMm: 120, layouts: [[back, front], [front], [back]], stackedLayouts: [[front, back], [front], [back]] }
    }
    // both sides of the back insert: the inside one is seen through a clear tray
    case 'inlay':
    case 'inlayInside': {
      const [left, right, middle] = kind === 'inlay' ? (['spine', 'spine_right', 'back'] as const) : (['spine_inside', 'spine_right_inside', 'back_inside'] as const)
      const back: Panel = { id: middle, mm: backMm }
      return { kind, heightMm: spec.spineHeightMm, layouts: [[spine(left), back, spine(right)], [back], [spine(left)], [spine(right)]] }
    }
    case 'jacket': {
      const [back, front]: Panel[] = [{ id: 'back', mm: backMm }, { id: 'front', mm: coverMm }]
      return { kind, heightMm: spec.heightMm, layouts: [[back, spine('spine'), front], [front], [back], [spine('spine')]] }
    }
    case 'jacketInside': {
      const [left, right]: Panel[] = [{ id: 'booklet_back', mm: coverMm }, { id: 'back_inside', mm: backMm }]
      return { kind, heightMm: spec.heightMm, layouts: [[left, right], [left], [right]] }
    }
    case 'obi': {
      const obi = getObiDimensions(album)
      const panels: Panel[] = [
        { id: 'flap_back', mm: obi.backWidthMm, flex: true, maxMm: OBI_DIMENSION_LIMITS.backWidthMm.max },
        { id: 'flap_spine', mm: obi.spineWidthMm },
        { id: 'flap_front', mm: obi.frontWidthMm, flex: true, maxMm: OBI_DIMENSION_LIMITS.frontWidthMm.max },
      ]
      return { kind, heightMm: obi.heightMm, whole: true, layouts: [panels, ...panels.map((p) => [p])] }
    }
    case 'slipcase': {
      const sideMm = spec.widthMm + SLIPCASE_WALL_MM
      const panels: Panel[] = [
        { id: 'flap_back', mm: sideMm },
        spine('flap_spine', getCaseThicknessMm(album) + SLIPCASE_WALL_MM * 2),
        { id: 'flap_front', mm: sideMm },
      ]
      return { kind, heightMm: spec.heightMm + SLIPCASE_WALL_MM * 2, whole: true, layouts: [panels, ...panels.map((p) => [p])] }
    }
    // one strip each, its long side as wide as the front
    case 'slipcaseTop':
    case 'slipcaseBottom':
      return {
        kind,
        heightMm: getCaseThicknessMm(album) + SLIPCASE_WALL_MM * 2,
        layouts: [[{ id: kind === 'slipcaseTop' ? 'slipcase_top' : 'slipcase_bottom', mm: spec.widthMm + SLIPCASE_WALL_MM }]],
      }
    case 'page':
      return pageSheet(1, true)
    case 'extra':
      return extraSheet('booklet')
  }
}

/**
 * Scans of pages: spreads or single ones. `ratio` is a page's width by its
 * height; only pages that turn up can lie one above the other.
 */
function pageSheet(ratio: number, stackable: boolean): Sheet {
  const layouts = (mm: number): Panel[][] => [[{ id: 'page_left', mm }, { id: 'page_right', mm }], [{ id: 'page', mm }]]
  return {
    kind: 'page',
    heightMm: 120,
    layouts: layouts(120 * ratio),
    // measured across the stack, where a page is as high as it is wide
    ...(stackable ? { stackedLayouts: layouts(120 / ratio) } : {}),
  }
}

/** photo books are upright more often than square */
export const EXTRA_PAGE_RATIO = 0.72

/** The pictures of an extra: pages like the booklet's, or one card at a time. */
export function extraSheet(format: 'booklet' | 'accordion' | 'sheet' | 'card', ratio = EXTRA_PAGE_RATIO, top = false): Sheet {
  if (format === 'card') return { kind: 'extra', heightMm: 120, layouts: [[{ id: 'page', mm: 120 * ratio }]] }
  return { ...pageSheet(ratio, top), kind: 'extra' }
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

/** First guess for a fresh scan. */
export function initialLines(sheet: Sheet, layout: number, aspect: number): number[] {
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
  /** one per panel (empty for a sheet kept whole) */
  cuts: PictureCut[]
  /** the sheet in one piece, when it is kept whole */
  whole?: PictureCut
  /** panel widths as fractions of the trimmed sheet; they add up to 1 */
  shares: number[]
  widthsMm: number[]
  heightMm: number
  /** the panels lay one above the other on the scan, the first on top */
  stacked?: boolean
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

/**
 * What the lines say about each panel. `stacked`: the picture lies on its side
 * for cutting (a quarter anticlockwise), and the panels are stood up again.
 */
export function cutSheet(
  bounds: { width: number; height: number },
  { lines, top, bottom, rotation }: CutFrame,
  sheet: Sheet,
  layout: Panel[],
  heightMm: number,
  stacked = false,
): SheetCut {
  const cut = (from: number, to: number): PictureCut => {
    const c = { rotation, x: from, y: top, w: to - from, h: bottom - top }
    return stacked ? standUp(c) : c
  }
  const [first, last] = [lines[0], lines[lines.length - 1]]
  return {
    layout,
    cuts: sheet.whole ? [] : layout.map((_, i) => cut(lines[i], lines[i + 1])),
    whole: sheet.whole ? cut(first, last) : undefined,
    shares: lines.slice(1).map((x, i) => (x - lines[i]) / (last - first)),
    widthsMm: measurePanels(lines, { width: bounds.width, height: (bottom - top) * bounds.height }, heightMm),
    heightMm,
    ...(stacked ? { stacked } : {}),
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

/** panelBackground with stand-ins under it, the best first: they show until the picture has loaded. */
export function layeredBackground(...layers: ReturnType<typeof panelBackground>[]) {
  const join = (key: keyof ReturnType<typeof panelBackground>) => layers.map((l) => l[key]).join(', ')
  return {
    backgroundImage: join('backgroundImage'),
    backgroundSize: join('backgroundSize'),
    backgroundPosition: join('backgroundPosition'),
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

/** a horizontal stretch of a picture, as fractions of its width */
export interface PanelSource {
  url: string
  from: number
  to: number
}

/** pixel widths of panels set side by side at heightPx, in proportion to their millimetres */
export function panelSlots(widthsMm: number[], heightMm: number, heightPx: number): number[] {
  return widthsMm.map((mm) => Math.max(1, Math.round((mm / heightMm) * heightPx)))
}

/** widest picture a sheet kept whole is stored at, as when it is cut in one piece */
const MAX_WHOLE_PX = 4096

/**
 * A sheet kept in one picture, put together panel by panel: how one scanned
 * panel replaces its part of an unfolded OBI or outer case.
 */
export async function composePanels(sources: PanelSource[], widthsMm: number[], heightMm: number): Promise<string> {
  const images = await Promise.all(
    sources.map(async ({ url }) => {
      if (!url) return null
      const image = new Image()
      image.src = url
      await image.decode()
      return image
    }),
  )
  const totalMm = widthsMm.reduce((a, b) => a + b, 0)
  const tallest = Math.max(...images.map((i) => i?.naturalHeight || 1200))
  const heightPx = Math.max(1, Math.round(Math.min(tallest, 2400, (MAX_WHOLE_PX * heightMm) / totalMm)))
  const slots = panelSlots(widthsMm, heightMm, heightPx)
  const canvas = document.createElement('canvas')
  canvas.width = slots.reduce((a, b) => a + b, 0)
  canvas.height = heightPx
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable.')
  let x = 0
  images.forEach((image, i) => {
    if (!image) {
      x += slots[i]
      return
    }
    const { from, to } = sources[i]
    const w = image.naturalWidth || canvas.width
    const h = image.naturalHeight || heightPx
    context.drawImage(image, from * w, 0, Math.max(1, (to - from) * w), h, x, 0, slots[i], heightPx)
    x += slots[i]
  })
  return canvas.toDataURL('image/png')
}
