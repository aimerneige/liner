import { describe, expect, it } from 'vitest'
import { nextDiscNo, withExtraDiscs, type Album, type AlbumDetail } from '../api/client'
import { bookletThicknessMm, lidProfile, trayProfile } from './album'
import { caseArt, spineArt } from './caseArt'
import { discTag, isSilentDisc, packAlbum, recordableLabel } from './liner'

const baseAlbum: Album = {
  id: 'al-1',
  name: 'After Hours',
  artist: 'Test Artist',
  year: 2024,
  genre: 'Electronic',
  songCount: 4,
  duration: 900,
  starred: false,
  coverUrl: '/api/cover/c1',
  sourceCoverUrl: '/api/cover/c1',
}

const detailAlbum: AlbumDetail = {
  ...baseAlbum,
  original: { name: baseAlbum.name, artist: baseAlbum.artist },
  notes: '',
  obiText: '',
  discs: [
    { no: 1, tracks: [] },
    { no: 2, tracks: [] },
  ],
  assets: [],
  booklet: [],
  extras: [],
  photos: [],
  canEdit: true,
}

describe('tray and spine material', () => {
  it.each([
    ['jewel', 10.4, 2.64992],
    ['slim', 5.2, 1.32496],
    ['fatbox', 24, 2.8],
    ['digipak', 8, 0],
    ['sleeve', 4, 0],
  ] as const)('centres the automatic %s spine between two equally thick panels', (caseType, thickness, clear) => {
    const art = spineArt(packAlbum({ ...baseAlbum, packaging: { caseType } }))
    expect(art.thicknessMm).toBe(thickness)
    expect(art.spinePaper * thickness).toBeCloseTo(thickness - clear, 4)
  })

  it('keeps template and custom fold sizes independent of the automatic display width', () => {
    const album = packAlbum(baseAlbum)
    expect(spineArt(album).spineWidthMm).toBe(6.5)
    expect(spineArt({ ...album, spineWidthMm: 6.5 }).spinePaper).toBeCloseTo(6.5 / 10.4)
    expect(spineArt({ ...album, caseThicknessMm: 15 }).spinePaper).toBeCloseTo(12.2 / 15)
    // a fold wider than the room between the panels is fitted into it
    expect(spineArt({ ...album, caseThicknessMm: 10, spineWidthMm: 12 }).spinePaper).toBeCloseTo(.7452)
  })

  it.each([5.2, 10.4, 15, 24])('lays panel, booklet, tabs and trays of a %s mm case behind one another', (thickness) => {
    const { flangeMm, rimMm, slotMm, tabMm } = lidProfile(thickness)
    for (const pages of [4, 12, 60, 400]) {
      const booklet = bookletThicknessMm(thickness, pages)
      expect(booklet).toBeGreaterThan(0)
      expect(booklet).toBeLessThan(slotMm)
    }
    expect(rimMm + slotMm + tabMm).toBeLessThan(flangeMm)
    for (const [trays, baseDisc] of [[1, false], [1, true], [2, false], [3, false]] as const) {
      for (const paper of [false, true]) {
        const { frontMm, pitchMm, trayMm, pin, flips, base } = trayProfile(thickness, trays, baseDisc, paper)
        const floor = thickness - rimMm
        expect(frontMm).toBeGreaterThan(rimMm + slotMm + tabMm)
        expect(frontMm + pitchMm * (trays - 1) + trayMm).toBeLessThan(floor)
        expect(trayMm).toBeLessThan(pitchMm)
        expect(flips).toHaveLength(trays)
        expect(!!base).toBe(baseDisc && !paper)
        const spines = base ? [...flips, base] : flips
        spines.forEach(({ leftMm, topMm, edgeMm, footMm, footDepthMm }, i) => {
          // the raised spine slopes down to its own panel, well short of the disc
          expect(footMm).toBeGreaterThan(edgeMm)
          expect(footMm - edgeMm).toBeLessThan((footDepthMm - topMm) * .4)
          expect(footMm).toBeLessThan(17)
          expect(footDepthMm).toBeGreaterThan(topMm)
          if (!paper) {
            // it holds the pins of the lid, and once turned over them it stays clear of the back card
            expect(pin.xMm).toBeGreaterThan(leftMm)
            expect(pin.xMm).toBeLessThan(edgeMm)
            expect(pin.depthMm).toBeGreaterThan(topMm)
            expect(2 * pin.depthMm - topMm).toBeLessThan(floor)
          }
          // and nests inside the one in front of it
          if (i) expect(topMm).toBeGreaterThan(spines[i - 1].topMm)
          if (i) expect(edgeMm).toBeLessThan(spines[i - 1].edgeMm)
        })
      }
    }
  })

  it('makes the booklet as thick as its pages, but never thicker than the room under the tabs', () => {
    const mm = (patch: Partial<AlbumDetail>) => caseArt(packAlbum({ ...detailAlbum, ...patch })).bookletMm
    const pages = (count: number) => Array.from({ length: count }, (_, i) => ({ id: i, imageUrl: '/p' + i })) as AlbumDetail['booklet']
    expect(mm({ booklet: pages(20) })).toBeGreaterThan(mm({ booklet: pages(6) }))
    expect(mm({ booklet: pages(300) })).toBeLessThan(lidProfile(10.4).slotMm)
    expect(mm({ booklet: pages(6), packaging: { bookletFormat: 'sheet' } })).toBeLessThan(mm({}))
    expect(mm({ packaging: { caseType: 'digipak' } })).toBe(0)
  })

  it('seats booklets left, centre or right by album, independent of the disc and artwork', () => {
    const seats = new Set<number>()
    for (let i = 0; i < 12; i++) {
      const album = packAlbum({ ...detailAlbum, id: String(i) })
      const seat = caseArt(album).bookletSeat
      expect(caseArt({ ...album, title: 'Edited', trayType: 'solid' }, 1).bookletSeat).toBe(seat)
      seats.add(seat)
    }
    expect(seats).toEqual(new Set([-1, 0, 1]))
  })

  it('defaults to clear with a charcoal colour ready for solid mode', () => {
    expect(caseArt(packAlbum(baseAlbum))).toMatchObject({ trayType: 'clear', trayColor: '#1a1a1a' })
  })

  it('keeps the uploaded card available for editing even behind an opaque tray', () => {
    const art = caseArt(packAlbum({
      ...detailAlbum,
      assets: [{ id: 2, kind: 'back_inside', url: '/api/assets/2', width: 1380, height: 1180 }],
      packaging: { trayType: 'solid', trayColor: '#a42855', trayStyle: 'clear' },
    }))
    expect(art).toMatchObject({ trayType: 'solid', trayColor: '#a42855', innerInlay: '/api/assets/2' })
  })

  it.each(['transparent', '#ffffff88', 'invalid'])('rejects non-opaque or malformed colour %s', (trayColor) => {
    const art = caseArt(packAlbum({ ...baseAlbum, packaging: { trayType: 'solid', trayColor } }))
    expect(art.trayColor).toBe('#1a1a1a')
  })

  it.each([
    ['auto', 'clear', '#1a1a1a'],
    ['clear', 'clear', '#1a1a1a'],
    ['dark', 'solid', '#1a1a1a'],
    ['white', 'solid', '#f3f1ea'],
    ['colored', 'solid', '#336699'],
  ] as const)('reads the old %s preset', (trayStyle, trayType, trayColor) => {
    const art = caseArt(packAlbum({ ...baseAlbum, color: '#336699', packaging: { trayStyle } }))
    expect(art).toMatchObject({ trayType, trayColor })
  })
})

describe('packAlbum disc cover fill', () => {
  it('fills selected discs with the album cover while keeping others generated', () => {
    const packed = packAlbum({ ...detailAlbum, packaging: { discCoverFill: { '1': true } } })
    const art = caseArt(packed, 0)
    expect(art.discLabels[0]).toBe('/api/cover/c1?size=600')
    expect(art.discLabels[1]).toContain('data:image/svg+xml')
  })

  it('prefers uploaded disc labels over cover fill', () => {
    const packed = packAlbum({
      ...detailAlbum,
      packaging: { discCoverFill: { '1': true } },
      assets: [{ id: 9, kind: 'disc', discNo: 1, url: '/api/assets/9', width: 800, height: 800 }],
    })
    const art = caseArt(packed, 0)
    expect(art.discLabels[0]).toBe('/api/assets/9')
  })

  it('also reflects disc 1 cover fill on summary album before detail loads', () => {
    const packed = packAlbum({ ...baseAlbum, packaging: { discCoverFill: { '1': true } } })
    const art = caseArt(packed, 0)
    expect(art.discLabel).toBe('/api/cover/c1?size=600')
  })
})

describe('extra (video) discs', () => {
  const song = (id: string, disc: number) =>
    ({ id, title: id, album: 'a', albumId: 'al-1', artist: 'x', track: 1, discNumber: disc, duration: 1, coverUrl: '', starred: false, hasLyrics: false }) as const
  const withAudio: AlbumDetail = {
    ...detailAlbum,
    discs: [{ no: 1, tracks: [song('s1', 1)] }],
    assets: [{ id: 7, kind: 'disc', discNo: 2, url: '/api/assets/7', width: 800, height: 800 }],
  }

  it('adds packaging.extraDiscs after the audio discs, with their label and format', () => {
    const d = withExtraDiscs({ ...withAudio, packaging: { extraDiscs: [{ no: 2, format: 'bd', title: 'Live' }] } })
    expect(d.discs.map((x) => [x.no, x.extra ?? 'audio', x.title])).toEqual([
      [1, 'audio', undefined],
      [2, 'bd', 'Live'],
    ])
    expect(d.discs[1].artUrl).toBe('/api/assets/7')
    expect(isSilentDisc(d.discs[1])).toBe(true)
    const art = caseArt(packAlbum(d), 1)
    expect(art.discFormats).toEqual(['cd', 'bd'])
    expect(art.discLabels[1]).toBe('/api/assets/7')
    expect(discTag(d, d.discs[1])).toBe('DISC 2 · BD')
    expect(discTag(d, d.discs[0])).toBe('DISC 1')
  })

  it('is idempotent and drops removed or colliding extras', () => {
    const once = withExtraDiscs({ ...withAudio, packaging: { extraDiscs: [{ no: 1, format: 'dvd' }, { no: 3, format: 'dvd' }] } })
    expect(once.discs.map((x) => x.no)).toEqual([1, 3])
    expect(withExtraDiscs(once).discs).toHaveLength(2)
    const removed = withExtraDiscs({ ...once, packaging: {} })
    expect(removed.discs.map((x) => x.no)).toEqual([1])
  })

  it('numbers a new extra disc after every disc in the case', () => {
    expect(nextDiscNo(withAudio)).toBe(2)
    expect(nextDiscNo({ ...withAudio, packaging: { extraDiscs: [{ no: 5, format: 'bd' }] } })).toBe(6)
  })

  it('counts extras in the shelf (summary) case thickness', () => {
    const packed = packAlbum({ ...baseAlbum, packaging: { extraDiscs: [{ no: 2, format: 'bd' }] } })
    expect(packed.discs?.map((x) => x.format)).toEqual([undefined, 'bd'])
  })
})

describe('album cover and printed front', () => {
  it('prints the album cover on the case until a front of its own is uploaded', () => {
    expect(caseArt(packAlbum(baseAlbum)).frontCover).toBe('/api/cover/c1?size=600')
    const art = caseArt(packAlbum({
      ...detailAlbum,
      assets: [{ id: 7, kind: 'front', url: '/api/assets/7', width: 600, height: 600 }],
    }))
    expect(art.frontCover).toBe('/api/assets/7?size=600')
    // the album keeps its own cover
    expect(packAlbum({ ...detailAlbum, assets: [{ id: 7, kind: 'front', url: '/api/assets/7', width: 600, height: 600 }] }).coverUrl).toBe('/api/cover/c1?size=600')
    // shelf albums carry the front as caseCoverUrl
    expect(caseArt(packAlbum({ ...baseAlbum, caseCoverUrl: '/api/assets/8' })).frontCover).toBe('/api/assets/8?size=600')
  })

  it('passes the inside of both spines to the case', () => {
    const art = caseArt(packAlbum({
      ...detailAlbum,
      assets: [
        { id: 3, kind: 'spine_inside', url: '/api/assets/3', width: 60, height: 1180 },
        { id: 4, kind: 'spine_right_inside', url: '/api/assets/4', width: 60, height: 1180 },
      ],
    }))
    expect(art).toMatchObject({ spineInsideUpload: '/api/assets/3', spineRightInsideUpload: '/api/assets/4' })
  })
})

describe('individual print deletions', () => {
  it('leaves only the selected panels empty, even with uploaded or library artwork', () => {
    const album = {
      ...detailAlbum,
      packaging: { blankPanels: ['front', 'back', 'spine'], obiEnabled: true },
      assets: [{ id: 1, kind: 'back' as const, url: '/back', width: 800, height: 800 }],
    }
    const art = caseArt(packAlbum(album))
    expect([art.frontCover, art.backInlay, art.spineInlay]).toEqual(['', '', ''])
    expect(art.insideFrontCover).toBeTruthy()
    expect(art.innerInlay).toBeTruthy()
    expect(art.rightSpineInlay).toBeTruthy()
    expect(art.obi).toBeDefined()
    expect(typeof art.discLabel).toBe('string')
    expect(caseArt(packAlbum({ ...album, packaging: {} })).backInlay).toBe('/back')
  })

  it('clears a single disc without changing the other disc or any inserts', () => {
    const album = { ...detailAlbum, packaging: { blankDiscs: [2], discCoverFill: { 2: true } } }
    const art = caseArt(packAlbum(album))
    expect(art.frontCover).toBeTruthy()
    expect(typeof art.discLabels[0]).toBe('string')
    expect(art.discLabels[1]).toEqual({ recordable: true, no: 2 })
    expect(recordableLabel(album, 2)).toEqual(art.discLabels[1])
  })
})

describe('legacy blank plastic cases', () => {
  const packaging = { blankCase: true, obiEnabled: true, slipcaseEnabled: true }

  it('removes the paper from the shelf and case without deleting the saved artwork', () => {
    const album = { ...baseAlbum, packaging, spineUrl: '/spine', obiUrl: '/obi' }
    const art = caseArt(packAlbum(album))
    expect(art).toMatchObject({ obi: undefined, slipcase: undefined })
    expect(art.discLabel).toEqual({ recordable: true })
    expect(recordableLabel(album, 1)).toEqual(art.discLabel)
    expect([art.frontCover, art.insideFrontCover, art.backInlay, art.innerInlay, art.spineInlay, art.rightSpineInlay]).toEqual(['', '', '', '', '', ''])
    const restored = caseArt(packAlbum({ ...album, packaging: { ...packaging, blankCase: false } }))
    expect(restored.obi?.url).toBe('/obi')
    expect(restored.spineUpload).toBe('/spine')
    expect(restored.slipcase).toBeDefined()
    expect(typeof restored.discLabel).toBe('string')
  })

  it('numbers CD-Rs and respects individual label and format overrides', () => {
    const album = { ...detailAlbum, packaging }
    const art = caseArt(packAlbum(album))
    expect(art.discLabels).toMatchObject([{ no: 1 }, { no: 2 }])
    expect(recordableLabel(album, 2)).toEqual(art.discLabels[1])
    const custom = caseArt(packAlbum({
      ...album, packaging: { ...packaging, discFormats: { 2: 'dvd' } },
      assets: [{ id: 9, kind: 'disc', discNo: 1, url: '/custom', width: 800, height: 800 }],
    }))
    expect(custom.discLabels[0]).toBe('/custom')
    expect(typeof custom.discLabels[1]).toBe('string')
    expect(caseArt(packAlbum({ ...album, packaging: { ...packaging, discCoverFill: { 1: true } } })).discLabel).toBe('/api/cover/c1?size=600')
  })

  it('keeps cardboard jackets intact when switching case types', () => {
    const art = caseArt(packAlbum({ ...baseAlbum, packaging: { ...packaging, caseType: 'sleeve' } }))
    expect(art.blankPanels).toEqual([])
    expect(art.obi).toBeDefined()
  })
})
