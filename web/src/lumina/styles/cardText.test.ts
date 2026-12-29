import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from '../core/store'
import type { LyricLine } from '../core/types'
import { boxProgress, layoutCardText } from './cardText'
import { computeLeadUV } from './prismMath'
import { sweepEdge } from './sweep'

const text = '星'.repeat(29)
const word = { text, start: 0, end: 29 }
const line: LyricLine = {
  ...word, id: 1, lang: 'ja', wordTimed: true, words: [word],
  background: { ...word, words: [word] },
  translation: '光'.repeat(50), romanization: 'hoshi '.repeat(20),
}

// Fixed metrics in ems so the assertions don't depend on installed fonts.
function context(height: number) {
  return {
    canvas: { width: 1000, height },
    lang: 'ja',
    measureText: (s: string) => ({ width: Array.from(s).reduce((w, c) => w + (c === ' ' ? 30 : 100), 0) }),
  } as unknown as CanvasRenderingContext2D
}

describe('3D lyric cards', () => {
  it.each(['space', 'prism'] as const)('fits all layers without losing the timed word on %s', (style) => {
    const settings = { ...DEFAULT_SETTINGS, style, fontScale: 1.6, showTranslation: true, showRoman: true }
    for (const height of [275, 460]) {
      const ctx = context(height)
      const type = { settings, font: 'Main', trFont: 'Sub', trLang: 'zh' }
      const { boxes, bgBoxes, captions, fontPx } = layoutCardText(ctx, line, type, style === 'prism' ? 'ALL' : '')
      for (const row of [boxes, bgBoxes]) {
        expect(row.map((b) => b.text).join('')).toBe(text)
        for (const b of row) {
          expect(b.x).toBeGreaterThan(0)
          expect(b.x + b.w).toBeLessThan(1000)
          expect(b.y).toBeGreaterThan(0)
          expect(b.y).toBeLessThan(height)
          expect(b.wordIndex).toBe(0)
        }
      }
      expect(captions.every((c) => c.y > 0 && c.y < height)).toBe(true)
      expect(captions.filter((c) => c.roman).map((c) => c.text).join(' ')).toBe(line.romanization?.trim())
      expect(captions.filter((c) => c.lang === 'zh').map((c) => c.text).join('')).toBe(line.translation)
      expect(ctx).toMatchObject({ lang: 'ja' })
      expect(boxes[0].y).toBeLessThan(boxes.at(-1)!.y)
      expect(boxProgress(boxes[0], word, 14.5)).toBe(1)
      expect(boxProgress(boxes[14], word, 14.5)).toBeCloseTo(0.5)
      expect(boxProgress(boxes[15], word, 14.5)).toBe(0)
      const lead = computeLeadUV(boxes, [word], 14.5, 0, 29, true, 1000, height, fontPx)
      expect(lead.u).toBeCloseTo((boxes[14].x + boxes[14].w / 2) / 1000)
      expect(lead.v).toBeCloseTo(1 - (boxes[14].y - fontPx * 0.34) / height)
    }
  })

  it('honors the two caption preferences independently', () => {
    for (const showRoman of [false, true]) for (const showTranslation of [false, true]) {
      const settings = { ...DEFAULT_SETTINGS, showRoman, showTranslation }
      const { captions } = layoutCardText(context(400), line, { settings, font: 'Main', trFont: 'Sub' })
      expect(captions.some((c) => c.roman)).toBe(showRoman)
      expect(captions.some((c) => !c.roman)).toBe(showTranslation)
    }
  })
})

it('sweeps through wrapped KTV fragments by ink width, one row at a time', () => {
  const parts = [
    { x: 50, width: 40, top: 0, bottom: 50 },
    { x: 5, width: 60, top: 50, bottom: 100 },
  ]
  expect(sweepEdge(parts, 0.2)).toEqual({ x: 70, top: 0, bottom: 50 })
  expect(sweepEdge(parts, 0.5)).toEqual({ x: 15, top: 50, bottom: 100 })
  expect(sweepEdge(parts, 1)).toEqual({ x: 65, top: 50, bottom: 100 })
  expect(sweepEdge([], 0.5)).toBeUndefined()
})
