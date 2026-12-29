import { describe, expect, it } from 'vitest'
import ark from './ld80-ark.bin?url&inline'
import fusion from './ld80-fusion.bin?url&inline'
import unifont from './ld80-unifont.bin?url&inline'
import { digitMetrics, gridSize, lyricPage, loadFont, typeset } from './vfd'

const urls = { ark, fusion, unifont }
const font = await loadFont('ark', true, urls)

describe('LD-80 bitmap display', () => {
  it('uses the native Ark Pixel and Unifont bitmaps without scaling the glyphs', () => {
    expect(font('A').width).toBe(6)
    expect(font('光').width).toBe(12)
    expect(font('光').rows).toEqual([0, 0x0400, 0x4440, 0x2480, 0x1500, 0x0400, 0xffe0, 0x1100, 0x1100, 0x1120, 0x2120, 0xc1e0])
    expect(font('の').rows).toHaveLength(12)
    expect(font('한').rows).toHaveLength(16)
    expect(font('한').width).toBe(16)
    expect(font('한')).not.toBe(font('글'))
    expect(font('\u{10ffff}')).toBe(font('\ufffd'))
  })

  it('offers each font with or without Unifont behind it', async () => {
    const bare = await loadFont('ark', false, urls)
    expect(bare('光')).toBe(font('光'))
    expect(bare('한')).toBe(bare('\ufffd'))
    expect(bare('\u2005').rows.some(Boolean)).toBe(false)

    const fused = await loadFont('fusion', false, urls)
    expect(fused('한').rows).toHaveLength(12)
    expect(fused('ก')).toBe(fused('\ufffd'))
    expect((await loadFont('fusion', true, urls))('ก').rows).toHaveLength(16)

    const uni = await loadFont('unifont', false, urls)
    expect(uni('光').width).toBe(16)
    expect(uni('ก')).toBe(font('ก'))
    expect(digitMetrics(bare)).toEqual({ cell: 6, top: 2, ink: 8 })
    expect(digitMetrics(uni)).toEqual({ cell: 8, top: 4, ink: 10 })
  })

  it('aligns mixed scripts and pangu spacing on the same grid', () => {
    const [row] = typeset(font, '光CD한', 80, undefined, true)
    expect(row.cells.map((c) => c.x)).toEqual([0, 15, 21, 30])
    expect(row.width).toBe(46)
    expect(row.height).toBe(16)
    expect(typeset(font, 'か\u3099', 80)[0].cells[0].glyph).toBe(font('が'))
  })

  it('wraps even a single long timed word without resetting the highlighted column', () => {
    const word = { text: '星空の下', start: 1, end: 2 }
    const rows = typeset(font, word.text, 24, [word])
    expect(rows.map((row) => row.width)).toEqual([24, 24])
    expect(rows[1].cells[0]).toMatchObject({ x: 0, span: 48, offset: 24, word })
  })

  it('keeps the timed word on the matrix while paging its captions independently', () => {
    const word = { text: '星空の下', start: 1, end: 3 }
    const lead = typeset(font, word.text, 24, [word])
    const captions = typeset(font, '春夏秋冬', 12)
    expect(lyricPage(lead, captions, 3, 0.9, 2.8)).toEqual([...lead, captions[3]])
    expect(lyricPage(lead, captions, 2, 0.65, 1.9)).toEqual([lead[0], captions[2]])
    expect(lyricPage(lead, captions, 2, 0.65, 2.1)).toEqual([lead[1], captions[2]])
    expect(lyricPage(lead, captions, 1, 1, 3)).toEqual([captions[3]])
    expect(lyricPage(lead, captions, 1, 0, 1)).toEqual([lead[0]])
    expect(lyricPage(lead, [], 2, 1, 3)).toEqual(lead)
  })

  it.each([1, 1.25, 1.5, 2, 3])('fits only whole physical dots at device scale %s', (dpr) => {
    for (const scale of [0.6, 1, 1.6]) {
      const w = 355 * dpr
      const h = 415 * dpr
      const { pitch, cols, rows } = gridSize(w, h, dpr, scale)
      expect(pitch).toBeGreaterThanOrEqual(1)
      expect([pitch, cols, rows].every(Number.isInteger)).toBe(true)
      expect(w - cols * pitch).toBeGreaterThanOrEqual(0)
      expect(w - cols * pitch).toBeLessThan(pitch)
      expect(h - rows * pitch).toBeGreaterThanOrEqual(0)
      expect(h - rows * pitch).toBeLessThan(pitch)
    }
  })
})
