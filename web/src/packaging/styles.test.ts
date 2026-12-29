import { describe, expect, it } from 'vitest'
import { CASE_TYPES } from './album'
import { caseArt } from './caseArt'
import { turned } from './glow'
import { artworkPalettes, contrast } from './motifs'
import { insideArea, playingTime, seconds } from './prints'
import { ARTWORK_STYLES, type Album, type CaseType } from './types'
import { artworkPatterns, isUpright } from './washi'

const tracks = (count: number, title = 'Song') => Array.from({ length: count }, (_, i) => ({ id: `${i}`, title: `${title} ${i + 1}`, duration: `${2 + i % 5}:${10 + i % 50}` }))
const album = (caseType: CaseType, over: Partial<Album> = {}): Album => ({
  id: 'a', title: '夜の音', artist: '林 & <Friends>', year: 2026, genre: 'Ambient', coverUrl: '/cover.png', color: '#365c78', ink: '#f1efdf',
  caseType, obiEnabled: true, shelfId: '', order: 0, tracks: [], discs: [{ id: 'd1', tracks: tracks(12) }], ...over,
})
const svgOf = (url: unknown) => {
  if (typeof url !== 'string') throw new Error('Expected printed artwork')
  return decodeURIComponent(url)
}
const sheets = (a: Album) => {
  const art = caseArt(a, 0, null)
  return { front: art.frontCover, back: art.backInlay, lid: art.insideFrontCover, tray: art.innerInlay, disc: art.discLabel, obi: art.obi!.url, spine: art.spineInlay }
}
const added = ARTWORK_STYLES.filter((style) => style !== 'geometric' && style !== 'halftone')

it.each(CASE_TYPES)('centres printed rings on the disc in a %s tray', (type) => {
  const a = album(type, { artworkStyle: 'geometric' })
  const centre = type === 'digipak' ? [700, 625] : type === 'sleeve' ? [625, 625] : [755, 590]
  expect(insideArea(a, 'back').disc).toEqual(centre)
  expect(svgOf(caseArt(a).innerInlay)).toContain(`<circle cx="${centre[0] / 2}" cy="${centre[1] / 2}" r="312"`)
})

describe('the added print styles', () => {
  it('draw every sheet of every case, whatever is known of the album', () => {
    const unknown = { artist: '', year: 0, genre: '', coverUrl: '' }
    const long = { title: '物語シリーズ セカンドシーズン 主題歌集 '.repeat(3), artist: 'Wilhelm Furtwängler, Elisabeth Schwarzkopf, Elisabeth Höngen & Hans Hopf', coverUrl: '' }
    for (const artworkStyle of added) {
      for (const type of CASE_TYPES) {
        for (const over of [{ coverUrl: '' }, { ...unknown, discs: [] }, { ...long, discs: [{ id: 'd1', tracks: tracks(40, 'A long name for a song') }] }, { color: 'red', ink: 'blue', coverUrl: '', obiDimensions: { frontWidthMm: 5, backWidthMm: 5 } }]) {
          for (const [name, url] of Object.entries(sheets(album(type, { artworkStyle, ...over })))) {
            const svg = svgOf(url)
            expect([artworkStyle, type, name, svg.match(/NaN|undefined|Infinity|textLength|="-\d+[\d.]*" height=|<Friends>/)?.[0]]).toEqual([artworkStyle, type, name, undefined])
            expect(url).not.toMatch(/[\s'"()]/)
            expect(new DOMParser().parseFromString(svg.slice(svg.indexOf('<svg')), 'image/svg+xml').querySelector('parsererror')).toBeNull()
          }
        }
      }
    }
  })

  it('print whole words on the narrow front of a standard OBI', () => {
    for (const artworkStyle of ['halftone', 'tape', 'rings', 'glow'] as const) {
      const obi = svgOf(caseArt(album('jewel', { artworkStyle, coverUrl: '' }), 0, null).obi!.url)
      expect([artworkStyle, obi.includes('>COMPACT<'), obi.includes('…')]).toEqual([artworkStyle, true, false])
    }
  })

  it('name every track, also of a large set', () => {
    const discs = [1, 2, 3, 4, 5].map((n) => ({ id: `d${n}`, tracks: tracks(22) }))
    for (const artworkStyle of added) {
      const back = svgOf(caseArt(album('fatbox', { artworkStyle, discs }), 0, null).backInlay)
      expect(back).toContain('data-tracks="110"')
      expect(back).not.toContain('>+ ')
    }
  })

  it('set spines that can be read in every palette', () => {
    for (const artworkStyle of added) {
      for (const { color, ink, id } of artworkPalettes) {
        const art = caseArt(album('jewel', { artworkStyle, color, ink, artworkPalette: id }), 0, null)
        expect(contrast(art.color, art.ink)).toBeGreaterThan(4.5)
        expect(art.spinePrint).toMatchObject({ style: artworkStyle, ground: expect.stringContaining('data:image/svg+xml') })
      }
    }
  })
})

describe('tape', () => {
  it('adds up the playing time, unless a length is missing', () => {
    expect([seconds('3:24'), seconds('1:02:03'), seconds()]).toEqual([204, 3723, 0])
    expect(playingTime([{ id: '', tracks: [{ id: '', title: '', duration: '59:30' }, { id: '', title: '', duration: '1:05' }] }])).toBe('1:00:35')
    expect(playingTime([{ id: '', tracks: [{ id: '', title: '', duration: '3:00' }, { id: '', title: '' }] }])).toBe('')
  })
})

describe('rings', () => {
  it('give a track the area of its length, the first inside', () => {
    const discs = [{ id: 'd', tracks: [{ id: '1', title: 'Short', duration: '2:00' }, { id: '2', title: 'Long', duration: '6:00' }] }]
    const label = svgOf(caseArt(album('jewel', { artworkStyle: 'rings', discs })).discLabel)
    const [first, second] = [...label.split('data-rings="2"')[1].matchAll(/r="([\d.]+)" stroke="[^"]+" stroke-width="([\d.]+)"/g)].slice(0, 2).map(([, r, w]) => ({ r: Number(r), area: Number(r) * (Number(w) + 5) }))
    expect(first.r).toBeLessThan(second.r)
    expect(second.area / first.area).toBeCloseTo(3, 1)
    expect(label).toContain('Short')
  })
})

describe('washi', () => {
  it('stands Japanese titles upright and lays Latin ones across', () => {
    expect(['夜の音', '残響散歌 (TV)', 'Night Sounds', 'Best of 林', '', '春'.repeat(40)].map(isUpright)).toEqual([true, true, false, false, false, false])
  })

  it('prints the paper that was chosen, or always the same one', () => {
    for (const artworkPattern of artworkPatterns) {
      expect(svgOf(caseArt(album('slim', { artworkStyle: 'washi', artworkPattern })).backInlay)).toContain(`data-pattern="${artworkPattern}"`)
    }
    const twice = [1, 2].map(() => caseArt(album('slim', { artworkStyle: 'washi' })).backInlay)
    expect(twice[0]).toBe(twice[1])
  })
})

describe('glow', () => {
  it('turns a hue and keeps its lightness', () => {
    expect(turned('#ff0000', 120)).toBe('#00ff00')
    expect(turned('#ff0000', 0)).toBe('#ff0000')
    expect(turned('#808080', 0, 0.5)).not.toBe('#808080')
  })
})
