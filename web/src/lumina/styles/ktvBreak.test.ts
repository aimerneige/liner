import { expect, it } from 'vitest'
import type { LyricLine } from '../core/types'
import { ktvBreak } from './ktvBreak'

const line = (id: number, start: number, end: number, more: Partial<LyricLine> = {}): LyricLine =>
  ({ id, text: 'la', start, end, words: [{ text: 'la', start, end }], ...more }) as LyricLine

it('clears the KTV stage in a long interlude and brings the next lines back early', () => {
  const lines = [line(0, 10, 14), line(1, 40, 44)]
  const at = (t: number) => ktvBreak(lines, t)
  expect([0, 12, 14, 15.9, 16, 34.9, 35, 41].map(at)).toEqual(['sing', 'sing', 'linger', 'linger', 'rest', 'rest', 'sing', 'sing'])
})

it('turns straight to the next line after a short pause', () => {
  const lines = [line(0, 10, 14), line(1, 24, 28)]
  expect([14, 17, 23].map((t) => ktvBreak(lines, t))).toEqual(['sing', 'sing', 'sing'])
})

it('clears after the last line, but not before its backing vocals are over', () => {
  const lines = [line(0, 10, 14, { background: { text: 'ah', words: [], start: 13, end: 18 } })]
  expect([15, 19.9, 20, 300].map((t) => ktvBreak(lines, t))).toEqual(['linger', 'linger', 'rest', 'rest'])
  expect(ktvBreak([], 5)).toBe('sing')
})
