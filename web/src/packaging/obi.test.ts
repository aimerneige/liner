import { describe, expect, it } from 'vitest'
import { getObiDimensions, getObiLayout } from './obi'
import { getArtworkCrop } from './cropArtwork'
import { getObiArtwork } from './generatedCover'
import { getCaseDepth } from './album'

describe('OBI dimensions', () => {
  it('follows standard dimensions by default and adapts to variable case thickness and case types', () => {
    const depth = getCaseDepth({})
    const mm = (value: number) => Math.round((value * 300) / 118 * 1e6) / 1e6
    // 印刷厂标准宝丽盒：高 121、正背各 30、侧脊为外壳厚度 10.4。
    expect(getObiLayout({})).toEqual({ frontWidth: mm(30), backWidth: mm(30), height: mm(121), depth, width: mm(30) * 2 + depth })

    // 显式指定外盒厚度（如 14mm 限定盒、24mm Fatbox、5.2mm 薄盒）时，OBI 侧脊同步匹配外盒厚度
    const thickAlbum = { spineWidthMm: 6.5, caseThicknessMm: 14 }
    expect(getObiLayout(thickAlbum).depth).toBeCloseTo((14 * 300) / 118, 5)
    const fatbox = { caseType: 'fatbox' as const }
    expect(getObiLayout(fatbox).depth).toBeCloseTo((24 * 300) / 118, 5)
    const slim = { caseType: 'slim' as const }
    expect(getObiLayout(slim).depth).toBeCloseTo((5.2 * 300) / 118, 5)

    // 纸盒 / 纸套默认使用 125mm 整高 OBI
    const digipak = { caseType: 'digipak' as const, caseThicknessMm: 8 }
    expect(getObiLayout(digipak).height).toBeCloseTo((125 * 300) / 118, 5)
    expect(getObiLayout(digipak).depth).toBeCloseTo((8 * 300) / 118, 5)
  })

  it('keeps legacy uploaded scans on their original geometry until they are recropped', () => {
    const legacy = getObiLayout({ obiUrl: 'data:image/png;base64,scan', obiDimensions: { backWidthMm: 12 } })
    expect(legacy.frontWidth).toBeCloseTo(46, 5)
    expect(legacy.height).toBeCloseTo((125 * 300) / 118, 5)
    const recropped = getObiLayout({ obiUrl: 'data:image/png;base64,scan', obiDimensions: { frontWidthMm: 15, backWidthMm: 12 } })
    expect(recropped.frontWidth).toBeCloseTo((15 * 300) / 118, 5)
    expect(recropped.height).toBeCloseTo((121 * 300) / 118, 5)
  })

  it('applies custom front, back, spine widths and height accurately', () => {
    const album = {
      title: 'Custom OBI',
      artist: 'Artist',
      year: 2026,
      genre: 'Ambient',
      color: '#336644',
      ink: '#ffffff',
      coverUrl: '/cover.png',
      obiText: '初回生産限定盤',
      obiDimensions: { frontWidthMm: 15, backWidthMm: 10, spineWidthMm: 18, heightMm: 125 },
      caseThicknessMm: 18,
    }
    const layout = getObiLayout(album)
    expect(layout.frontWidth).toBeCloseTo((15 * 300) / 118, 5)
    expect(layout.backWidth).toBeCloseTo((10 * 300) / 118, 5)
    expect(layout.height).toBeCloseTo((125 * 300) / 118, 5)
    expect(layout.depth).toBeCloseTo((18 * 300) / 118, 5)
    expect(layout.width).toBeCloseTo(layout.backWidth + layout.depth + layout.frontWidth, 5)
    const crop = getArtworkCrop('obi', album)
    expect(crop.width / crop.height).toBeCloseTo(layout.width / layout.height, 5)
    const source = decodeURIComponent(getObiArtwork(album))
    expect(source).toContain(`viewBox="0 0 ${layout.width} ${layout.height}"`)
    expect(source).toContain('初回生産限定盤')
    expect(source).toContain(`data-obi-panel="spine" transform="translate(${layout.backWidth} 0)`)
    expect(source).toContain(`data-obi-panel="front" transform="translate(${layout.backWidth + layout.depth} 0)`)
  })

  it('uses defaults for invalid widths and allows a full-back or wide-front OBI', () => {
    for (const backWidthMm of [NaN, Infinity, 0, 145]) {
      expect(getObiDimensions({ obiDimensions: { backWidthMm } })).toEqual(getObiDimensions({}))
    }
    for (const frontWidthMm of [NaN, 9, 90]) {
      expect(getObiDimensions({ obiDimensions: { frontWidthMm } })).toEqual(getObiDimensions({}))
    }
    expect(getObiDimensions({ obiDimensions: { backWidthMm: 140 } }).backWidthMm).toBe(140)
    expect(getObiDimensions({ obiDimensions: { frontWidthMm: 75 } }).frontWidthMm).toBe(75)
  })
})
