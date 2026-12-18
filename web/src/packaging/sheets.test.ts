import { describe, expect, it } from 'vitest'
import type { Album } from '../api/client'
import { caseArt, slipcasePaper } from './caseArt'
import { packAlbum } from './liner'
import { estimateLines, extraSheet, getSheet, guessLayout, initialLines, measurePanels, moveLine, panelBackground, panelSlots, sheetPackaging, type SheetCut, type SheetKind } from './sheets'

const cutOf = (kind: SheetKind, widthsMm: number[], heightMm: number, album = {}): SheetCut => {
  const total = widthsMm.reduce((a, b) => a + b, 0)
  return { layout: getSheet(kind, album).layouts[0], parts: [], shares: widthsMm.map((w) => w / total), widthsMm, heightMm }
}
const ids = (kind: SheetKind, album = {}) => getSheet(kind, album).layouts[0].map((p) => p.id)

describe('printed sheets', () => {
  it('cuts the booklet into 2, both sides of the back insert into 3 and the OBI and outer case into 3', () => {
    expect(ids('booklet')).toEqual(['booklet_back', 'front'])
    expect(ids('inlay')).toEqual(['spine', 'back', 'spine_right'])
    expect(ids('inlayInside')).toEqual(['spine_inside', 'back_inside', 'spine_right_inside'])
    expect(ids('obi')).toEqual(['flap_back', 'flap_spine', 'flap_front'])
    expect(ids('slipcase')).toEqual(ids('obi'))
    expect(ids('jacket', { caseType: 'digipak' })).toEqual(['back', 'spine', 'front'])
  })

  it('recognises a spread, a single side and an insert without its spines by shape', () => {
    const booklet = getSheet('booklet', {})
    expect(booklet.layouts[guessLayout(booklet, 2)]).toHaveLength(2)
    expect(booklet.layouts[guessLayout(booklet, 1)].map((p) => p.id)).toEqual(['front'])
    for (const kind of ['inlay', 'inlayInside'] as const) {
      const sheet = getSheet(kind, {})
      expect(guessLayout(sheet, 151 / 118)).toBe(0)
      expect(guessLayout(sheet, 138 / 118)).toBe(1)
      // a spine scanned on its own
      expect(sheet.layouts[guessLayout(sheet, 7 / 118)]).toHaveLength(1)
    }
  })

  it('offers every panel of the back insert, OBI, outer case and paper case on its own', () => {
    for (const kind of ['inlay', 'inlayInside', 'obi', 'slipcase', 'jacket'] as const) {
      const sheet = getSheet(kind, kind === 'jacket' ? { caseType: 'digipak' } : {})
      const singles = sheet.layouts.filter((l) => l.length === 1).map((l) => l[0].id)
      expect(singles.sort()).toEqual([...sheet.layouts[0].map((p) => p.id)].sort())
    }
  })

  it('estimates the folds from the scan, whatever the thickness', () => {
    const inlay = getSheet('inlay', {})
    const at = (mm: number) => estimateLines(inlay.layouts[0], (138 + 2 * mm) / 118, 118)
    expect(at(6.5)[1]).toBeCloseTo(6.5 / 151, 4)
    expect(at(12)[2]).toBeCloseTo(150 / 162, 4)
    const digipak = { caseType: 'digipak' as const }
    const jacket = estimateLines(getSheet('jacket', digipak).layouts[0], 292 / 125, 125)
    expect(jacket[1]).toBeCloseTo(140 / 292, 4)
    expect(jacket[2]).toBeCloseTo(152 / 292, 4)
    // a trimmed scan too narrow for its panels still gives rising lines from 0 to 1
    const narrow = estimateLines(inlay.layouts[0], 1, 118)
    expect(narrow[0]).toBe(0)
    expect(narrow[3]).toBe(1)
    expect([...narrow].sort((a, b) => a - b)).toEqual(narrow)
  })

  it('finds the folded strips on the inside of the back insert like on its outside', () => {
    const inside = getSheet('inlayInside', {})
    const lines = initialLines(inside, 0, 151 / 118)
    expect(lines[1]).toBeCloseTo(6.5 / 151, 4)
    expect(lines[2]).toBeCloseTo(1 - 6.5 / 151, 4)
    expect(initialLines(inside, 1, 138 / 118)).toEqual([0, 1])
    expect(initialLines(inside, 2, 7 / 118)).toEqual([0, 1])
  })

  it('never lets lines cross or leave the scan', () => {
    const lines = [0, 0.4, 0.6, 1]
    expect(moveLine(lines, 1, 0.9)[1]).toBeLessThan(0.6)
    expect(moveLine(lines, 2, 0.1)[2]).toBeGreaterThan(0.4)
    expect(moveLine(lines, 0, -1)[0]).toBe(0)
    expect(moveLine(lines, 3, 2)[3]).toBe(1)
  })

  it('sets panels pasted into a whole sheet side by side at their real widths', () => {
    expect(panelSlots([25, 10, 60], 121, 1210)).toEqual([250, 100, 600])
    expect(panelSlots([0.01], 121, 100)).toEqual([1])
  })

  it('measures panels in mm from the height of the sheet', () => {
    const mm = measurePanels([0.1, 0.2, 0.9], { width: 2000, height: 1250 }, 125)
    expect(mm[0]).toBeCloseTo(20)
    expect(mm[1]).toBeCloseTo(140)
  })

  it('sets spine width, thickness, OBI size and outer case folds from the cut', () => {
    expect(sheetPackaging('inlay', cutOf('inlay', [6.4, 138, 6.6], 118), {})).toEqual({ spineWidthMm: 6.5 })
    expect(sheetPackaging('inlay', cutOf('inlay', [14, 138, 14], 118), {})).toEqual({ spineWidthMm: 14, caseThicknessMm: 14 })
    // a fatbox is already thicker than its spine paper
    expect(sheetPackaging('inlay', cutOf('inlay', [21, 138, 21], 118), { caseType: 'fatbox' })).toEqual({ spineWidthMm: 21 })
    expect(sheetPackaging('jacket', cutOf('jacket', [140, 9, 140], 125), { caseType: 'digipak' })).toEqual({ spineWidthMm: 9, caseThicknessMm: 9 })
    expect(sheetPackaging('obi', cutOf('obi', [25, 10.4, 60], 121), {})).toEqual({
      obiDimensions: { backWidthMm: 25, spineWidthMm: 10.4, frontWidthMm: 60, heightMm: 121 },
    })
    const { slipcaseFolds } = sheetPackaging('slipcase', cutOf('slipcase', [140, 20, 140], 126), {})
    expect(slipcaseFolds![0]).toBeCloseTo(140 / 300)
    expect(slipcaseFolds![1]).toBeCloseTo(160 / 300)
    expect(sheetPackaging('booklet', cutOf('booklet', [120, 120], 120), {})).toEqual({})
  })

  it('shows one panel of a whole sheet as a background', () => {
    expect(panelBackground('/s.png', 0.5, 1)).toMatchObject({ backgroundSize: '200% 100%', backgroundPosition: '100% 0' })
    expect(panelBackground('/s.png', 0, 1)).toMatchObject({ backgroundSize: '100% 100%', backgroundPosition: '0% 0' })
  })
})

describe('paper outer case', () => {
  const album: Album = {
    id: 'a', name: 'A', artist: 'B', songCount: 1, duration: 1, starred: false, coverUrl: '/c', sourceCoverUrl: '/c', slipcaseUrl: '/api/assets/5',
  }
  it('is absent until it is switched on, even with a scan stored', () => {
    expect(caseArt(packAlbum(album)).slipcase).toBeUndefined()
    const on = caseArt(packAlbum({ ...album, packaging: { slipcaseEnabled: true, slipcaseFolds: [0.46, 0.54] } })).slipcase
    expect(on).toMatchObject({ url: '/api/assets/5', folds: [0.46, 0.54] })
  })
  it('falls back to the usual folds when none are stored', () => {
    const [a, b] = caseArt(packAlbum({ ...album, packaging: { slipcaseEnabled: true } })).slipcase!.folds
    expect(a).toBeGreaterThan(0.45)
    expect(a + b).toBeCloseTo(1)
  })
  it('has scans for the sides above and below, or paper in a colour', () => {
    const asset = (id: number, kind: string) => ({ id, kind, discNo: 0, url: `/api/assets/${id}` })
    const base = packAlbum({ ...album, color: '#204060', packaging: { slipcaseEnabled: true } })
    const plain = caseArt(base)
    expect(plain.slipcase).toMatchObject({ top: undefined, bottom: undefined, color: slipcasePaper(plain.color) })
    expect(caseArt({ ...base, slipcaseColor: '#aa0011' }).slipcase!.color).toBe('#aa0011')
    expect(caseArt({ ...base, slipcaseColor: 'red' }).slipcase!.color).toBe(slipcasePaper(plain.color))
    const detail = { ...album, discs: [], assets: [asset(7, 'slipcase_top'), asset(8, 'slipcase_bottom')], packaging: { slipcaseEnabled: true } }
    expect(caseArt(packAlbum(detail as unknown as Album)).slipcase).toMatchObject({ top: '/api/assets/7', bottom: '/api/assets/8' })
    expect(ids('slipcaseTop')).toEqual(['slipcase_top'])
    expect(ids('slipcaseBottom')).toEqual(['slipcase_bottom'])
  })
})

describe('what comes with the album', () => {
  it('cuts books into spreads of their own shape and cards one at a time', () => {
    const book = extraSheet('booklet', 0.7)
    expect(book.layouts.map((l) => l.map((p) => p.mm / book.heightMm))).toEqual([[0.7, 0.7], [0.7]])
    expect(book.stackedLayouts).toBeUndefined()
    // a page 0.7 wide is 1 / 0.7 high when the scan's width is taken as its height
    expect(extraSheet('booklet', 0.7, true).stackedLayouts![1][0].mm / book.heightMm).toBeCloseTo(1 / 0.7)
    expect(extraSheet('card', 1.6).layouts.map((l) => l.length)).toEqual([1])
  })
  it('keeps the booklet square', () => {
    const page = getSheet('page', {})
    expect(page.layouts[0].map((p) => p.mm)).toEqual([120, 120])
    expect(page.stackedLayouts![0].map((p) => p.mm)).toEqual([120, 120])
  })
})
