import { describe, expect, it } from 'vitest'
import { CASE_TYPES, getCaseSpec } from './album'
import { caseArt } from './caseArt'
import { coverTone, drawScreen, inventedTone, readScreen } from './coverScreen'
import { artworkScreens, halftonePrints, spotInks } from './halftone'
import { artworkPalettes, contrast } from './motifs'
import { ARTWORK_STYLES, type Album, type ArtworkStyle, type CaseType } from './types'

const tracks = (disc: number, count: number) => Array.from({ length: count }, (_, i) => ({ id: `${disc}-${i}`, title: `Song ${i + 1}`, duration: '3:24' }))
const album = (caseType: CaseType, over: Partial<Album> = {}): Album => {
  const discs = over.discs ?? [{ id: 'd1', tracks: tracks(1, 12) }]
  return {
    id: 'a', title: '夜の音 (Live)', artist: '林 & Friends', year: 2026, genre: 'Ambient', coverUrl: '/cover.png', color: '#365c78', ink: '#f1efdf',
    caseType, obiEnabled: true, shelfId: '', order: 0, tracks: discs.flatMap((disc) => disc.tracks), ...over, discs,
  }
}
/** dark on the left, light on the right */
const SIZE = 32
const pixels = new Uint8ClampedArray(SIZE * SIZE * 4).map((_, i) => (i % 4 === 3 ? 255 : 40 + Math.floor(i / 4) % SIZE * 4))
const screen = readScreen(pixels, SIZE)
const svgOf = (url: string) => decodeURIComponent(url)

describe('cover screens', () => {
  it('stretches a flat cover to the full range and keeps its direction', () => {
    const tone = coverTone(screen)
    expect(tone(0, 0.5)).toBeLessThan(0.05)
    expect(tone(1, 0.5)).toBeGreaterThan(0.95)
    expect(tone(0.5, 0.5)).toBeGreaterThan(0.4)
    expect(tone(0.5, 0.5)).toBeLessThan(0.6)
    // mirrored beyond the edge
    expect(tone(1.1, 0.5)).toBeCloseTo(tone(0.9, 0.5), 5)
  })

  it('survives a single-coloured cover', () => {
    const flat = readScreen(new Uint8ClampedArray(SIZE * SIZE * 4).fill(255), SIZE)
    expect(coverTone(flat)(0.3, 0.3)).toBe(0.5)
    expect(flat.focus).toEqual([0.5, 0.5])
  })

  it('puts more ink where the picture is dark, and less in the negative', () => {
    const area = { x: 0, y: 0, width: 400, height: 400, pitch: 20, map: (x: number, y: number): [number, number] => [x / 400, y / 400] }
    const weight = (svg: string) => [...svg.matchAll(/stroke-width="([\d.]+)" d="([^"]+)"/g)].reduce((sum, [, size, d]) => sum + Number(size) ** 2 * d.split('M').length, 0)
    const dark = weight(drawScreen('dots', () => 0.1, area, '#000000'))
    const light = weight(drawScreen('dots', () => 0.9, area, '#000000'))
    expect(dark).toBeGreaterThan(light * 4)
    expect(weight(drawScreen('dots', () => 0.1, { ...area, negative: true }, '#000000'))).toBeCloseTo(light, 0)
    for (const kind of artworkScreens) expect(drawScreen(kind, coverTone(screen), area, '#000000')).not.toMatch(/NaN|undefined|Infinity/)
  })

  it('invents a steady picture for an album without a cover', () => {
    const [one, two] = [inventedTone(5), inventedTone(6)]
    const points = [0.1, 0.35, 0.6, 0.85].flatMap((u) => [0.2, 0.5, 0.8].map((v): [number, number] => [u, v]))
    expect(points.map((p) => one(...p))).toEqual(points.map((p) => inventedTone(5)(...p)))
    expect(points.map((p) => one(...p))).not.toEqual(points.map((p) => two(...p)))
    for (const p of points) {
      expect(one(...p)).toBeGreaterThanOrEqual(0)
      expect(one(...p)).toBeLessThanOrEqual(1)
    }
  })
})

describe('halftone prints', () => {
  it('finds readable inks for every palette', () => {
    for (const palette of artworkPalettes) {
      const inks = spotInks(album('jewel', { color: palette.color, ink: palette.ink, artworkPalette: palette.id }))
      expect(contrast(inks.key, inks.stock)).toBeGreaterThan(7)
      expect(contrast(inks.tone, inks.stock)).toBeGreaterThan(2)
      expect(inks.spot).not.toBe(inks.tone)
    }
  })

  it('carries the cover onto every sheet, and leaves it out until it has been read', () => {
    for (const type of CASE_TYPES) {
      for (const artworkScreen of artworkScreens) {
        const a = album(type, { artworkScreen })
        const prints = halftonePrints(a, screen)
        const sheets = [prints.back(), prints.inner('booklet'), prints.inner('back'), prints.disc(a.discs![0]), prints.obi()]
        for (const url of sheets) {
          expect(svgOf(url)).toContain(`data-screen="${artworkScreen}"`)
          expect(svgOf(url)).not.toMatch(/NaN|undefined/)
          expect(url).not.toMatch(/[\s'"()]/)
          // a case holds several of them at once
          expect(url.length).toBeLessThan(400_000)
        }
        expect(svgOf(halftonePrints(a).back())).not.toContain('data-screen')
      }
    }
  })

  it('keeps uploaded scans', () => {
    const a = album('digipak', { backCoverUrl: '/b.png', backInsideUrl: '/i.png', bookletBackUrl: '/k.png', obiUrl: '/o.png' })
    for (const artworkStyle of ARTWORK_STYLES) {
      const art = caseArt({ ...a, artworkStyle, discs: [{ id: 'x', labelUrl: '/d.png', tracks: [] }] }, 0, screen)
      expect([art.backInlay, art.innerInlay, art.insideFrontCover, art.obi!.url, art.discLabel]).toEqual(['/b.png', '/i.png', '/k.png', '/o.png', '/d.png'])
    }
  })
})

describe('every print style', () => {
  const styles = ARTWORK_STYLES
  /** different designs for the five case types; plastic cases may share one */
  const designs: Record<ArtworkStyle, number> = { geometric: 3, halftone: 5, tape: 4, rings: 3, washi: 3, glow: 4 }

  it('draw the back of every case in its own proportions, with every track on it', () => {
    const discs = [{ id: 'd1', tracks: tracks(1, 17) }, { id: 'd2', tracks: tracks(2, 16) }, { id: 'd3', tracks: tracks(3, 20) }]
    for (const artworkStyle of styles) {
      const layouts = new Set<string>()
      for (const type of CASE_TYPES) {
        const svg = svgOf(caseArt(album(type, { artworkStyle, discs }), 0, screen).backInlay)
        const [, width, height] = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/)!.map(Number)
        const [w, h] = getCaseSpec({ caseType: type }).backAspect
        expect(width / height).toBeCloseTo(w / h, 3)
        expect(svg).toContain('data-tracks="53"')
        expect(svg).not.toContain('>+ ')
        expect(svg).not.toContain('textLength')
        layouts.add(svg.replace(/data-case="\w+"/, ''))
      }
      expect([artworkStyle, layouts.size]).toEqual([artworkStyle, designs[artworkStyle]])
    }
  })

  it('tell the discs of a set apart', () => {
    const discs = [1, 2, 3].map((n) => ({ id: `d${n}`, tracks: tracks(1, 3) }))
    for (const artworkStyle of styles) {
      for (const type of ['slim', 'fatbox', 'digipak', 'sleeve'] as const) {
        expect(new Set(caseArt(album(type, { artworkStyle, discs }), 0, screen).discLabels).size).toBe(3)
      }
    }
  })

  it('print a front for an album without any cover, and only then', () => {
    for (const artworkStyle of styles) {
      expect(caseArt(album('jewel', { artworkStyle })).frontCover).toBe('/cover.png')
      expect(svgOf(caseArt(album('jewel', { artworkStyle, coverUrl: '' })).frontCover)).toContain('夜の音 (Live)')
    }
  })
})
