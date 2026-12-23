import { describe, expect, it } from 'vitest'
import type { LyricsPayload } from '../api/client'
import { buildLyrics } from './load'
import {
  dropWords, fillTimes, guessWords, lineAt, lineEnd, mergeLines, moveLine, readTime, readTiming, setLineEnd, setLineStart, setText, setWordStart,
  shiftLines, showTime, splitLine, tapEnd, tapLine, tapWord, untimed, writeTiming,
} from './timing'

const payload = (content: string, more: Partial<LyricsPayload> = {}): LyricsPayload =>
  ({ found: true, stored: true, offsetMs: 0, instrumental: false, content, ...more })
/** saved and opened again */
const again = (p: LyricsPayload, lines = readTiming(p, 60)) => {
  const out = writeTiming(lines, p, 60)
  return { out, ly: buildLyrics({ ...p, ...out } as LyricsPayload, 60, out.translations?.[0])! }
}

describe('saving', () => {
  it('keeps line times, ends, tags and duet parts', () => {
    const { out } = again(payload('[ti:Song]\n[00:01.00]v1:one\n[00:02.500]\n[00:04.00]v2:two\n[00:05.00]D:three'))
    expect(out.content).toBe('[ti:Song]\n[00:01.000]v1:one\n[00:02.500]\n[00:04.000]v2:two\n[00:05.000]D:three')
    expect(out.format).toBe('lrc')
  })

  it('keeps word times, pauses between words and backing vocals', () => {
    const src = '[00:01.000]<00:01.000>Hel<00:01.400>lo <00:01.700><00:02.000>you<00:02.600>\n[bg:<00:02.100>ooh<00:02.900>]\n[00:04.000]next'
    const { out, ly } = again(payload(src))
    expect(out.content).toBe(src)
    expect(out.format).toBe('elrc')
    expect(ly.lines[0].words.map((w) => [w.text, w.start, w.end])).toEqual([['Hel', 1, 1.4], ['lo ', 1.4, 1.7], ['you', 2, 2.6]])
    expect(ly.lines[0].background).toMatchObject({ text: 'ooh', start: 2.1 })
  })

  it('works the offsets into the times', () => {
    const p = payload('[offset:500]\n[00:03.00]one', { offsetMs: 1000, translations: [{ lang: 'en', content: '[00:03.00]eins' }] })
    const lines = readTiming(p, 60, -200)
    expect(lines[0].start).toBe(1.7)
    const { out } = again(p, lines)
    expect(out).toMatchObject({ content: '[00:01.700]one', offsetMs: 0, translations: [{ content: '[00:01.700]eins' }] })
  })

  it('takes translations and romaji along when lines move, are split or change places', () => {
    const p = payload('[00:01.00]a\n[00:02.00]b c\n[00:03.00]d', {
      translations: [{ lang: 'en', content: '[00:01.000]A\n[00:02.000]BC\n[00:03.000]D', ai: true }, { lang: 'fr', content: '[00:40.00]nowhere' }],
      romaji: '[00:01.000]ra\n[00:02.000]\n[00:03.000]rd',
    })
    let lines = readTiming(p, 60)
    lines = splitLine(lines, 1, 1)
    lines[0] = moveLine(lines[0], 10)
    const { out, ly } = again(p, lines)
    expect(ly.lines.map((l) => [l.text, l.translation, l.romanization])).toEqual([
      ['b', 'BC', undefined], ['c', undefined, undefined], ['d', 'D', 'rd'], ['a', 'A', 'ra'],
    ])
    expect(out.translations![0].ai).toBe(true)
    // matched no line, and is still there
    expect(out.translations![1].content).toBe('[00:40.00]nowhere')
  })

  it('keeps a translation inside the file, and voices that begin together apart', () => {
    expect(again(payload('[00:01.00]Hello\n[00:01.00]你好\n[00:02.00]x')).ly.lines[0].translation).toBe('你好')
    const p = payload('[00:01.00]one\n[00:02.00]two')
    const lines = readTiming(p, 60)
    lines[1] = moveLine(lines[1], 1)
    expect(again(p, lines).ly.lines.map((l) => l.text)).toEqual(['one', 'two'])
  })

  it('turns plain text into timed lines', () => {
    const p = payload('one\ntwo\n\nthree', { format: 'text', translations: [{ lang: 'en', content: '[00:15.000]1\n[00:30.000]2\n[00:45.000]3' }] })
    let lines = readTiming(p, 60)
    expect(untimed(lines)).toBe(3)
    lines = tapLine(lines, 0, 5)
    lines = fillTimes(lines, 65)
    expect(lines.map((l) => l.start)).toEqual([5, 25, 45])
    expect(again(p, lines).ly.lines.map((l) => l.translation)).toEqual(['1', '2', '3'])
  })
})

describe('tapping', () => {
  const plain = () => readTiming(payload('one\nうた う\nend', { format: 'text' }), 60)

  it('ends the line being sung', () => {
    let lines = tapLine(plain(), 0, 1)
    lines = tapEnd(lines, 2)!
    expect(lineEnd(lines, 0)).toBe(2)
    expect(tapEnd(lines, 0.5)).toBeUndefined()
  })

  it('times words one after another', () => {
    let lines = tapWord(plain(), 1, 0, 5)
    lines = tapWord(lines, 1, 1, 5.4)
    lines = tapWord(lines, 1, 2, 6.1)
    lines = tapEnd(lines, 7)!
    expect(lines[1].words).toEqual([{ text: 'う', start: 5, end: 5.4 }, { text: 'た ', start: 5.4, end: 6.1 }, { text: 'う', start: 6.1, end: 7 }])
    // the next line cuts off what was only a guess
    lines = tapWord(lines, 2, 0, 6.8)
    expect(lineEnd(lines, 1)).toBe(6.8)
  })

  it('moves words with a line that is tapped again', () => {
    const lines = tapLine(readTiming(payload('[00:01.00]<00:01.00>a <00:01.50>b<00:02.00>'), 60), 0, 3)
    expect(lines[0].words!.map((w) => [w.start, w.end])).toEqual([[3, 3.5], [3.5, 4]])
  })
})

describe('changing times by hand', () => {
  const lines = () => readTiming(payload('[00:01.00]one\n[00:03.00]<00:03.00>a <00:03.50>b<00:04.00>\n[00:06.00]end'), 60)

  it('shifts one, the rest or all lines, not before the start', () => {
    expect(shiftLines(lines(), 1, 'line', 0.5).map((l) => l.start)).toEqual([1, 3.5, 6])
    expect(shiftLines(lines(), 1, 'after', -0.5).map((l) => l.start)).toEqual([1, 2.5, 5.5])
    expect(shiftLines(lines(), 1, 'all', -5).map((l) => l.start)).toEqual([0, 2, 5])
  })

  it('moves borders without turning anything around', () => {
    expect(setLineStart(lines(), 0, 9)[0].start).toBeCloseTo(2.9)
    expect(lineEnd(setLineEnd(lines(), 1, 1), 1)).toBeCloseTo(3.53)
    const l = setWordStart(lines()[1], 1, 3.2)
    expect(l.words!.map((w) => [w.start, w.end])).toEqual([[3, 3.2], [3.2, 4]])
    expect(setWordStart(lines()[1], 1, 9).words![1].start).toBeCloseTo(3.97)
  })

  it('knows the line at a time, whatever the order', () => {
    const l = lines()
    expect([0.5, 1, 5, 7].map((t) => lineAt(l, t))).toEqual([-1, 0, 1, 2])
    l[2] = moveLine(l[2], 0.2)
    expect(lineAt(l, 0.5)).toBe(2)
  })

  it('guesses and drops word times', () => {
    const g = guessWords(readTiming(payload('[00:01.00]one two\n[00:05.00]x'), 60), 0)
    expect(g[0].words!.map((w) => w.text)).toEqual(['one ', 'two'])
    expect(g[0].words![0].start).toBe(1)
    expect(dropWords(g, 0)[0].words).toBeUndefined()
  })
})

describe('changing text', () => {
  const line = () => readTiming(payload('[00:01.00]<00:01.00>a <00:02.00>b <00:03.00>c<00:04.00>'), 60)[0]

  it('keeps the times of the words that stay', () => {
    expect(setText(line(), 'a xx c').words).toEqual([{ text: 'a ', start: 1, end: 2 }, { text: 'xx ', start: 2, end: 3 }, { text: 'c', start: 3, end: 4 }])
    expect(setText(line(), 'a b').words!.map((w) => w.text).join('')).toBe('a b')
    for (const text of ['', 'zz', 'a b c d', 'q a b c', 'a b cc', 'a  b c', 'b c']) {
      const l = setText(line(), text)
      expect((l.words ?? []).map((w) => w.text).join('')).toBe(text)
      for (const w of l.words ?? []) expect(w.end).toBeGreaterThan(w.start)
    }
  })

  it('splits and merges with word times', () => {
    const [a, b] = splitLine([line()], 0, 2)
    expect([a.text, b.text, b.start]).toEqual(['a', 'b c', 2])
    const [m] = mergeLines([a, b], 1)
    expect(m.text).toBe('a b c')
    expect(m.words).toEqual(line().words)
    const [c, d] = splitLine([line()], 0, 5)
    expect([c.text, d.text, d.words]).toEqual(['a b c', '', undefined])
  })
})

it('reads and shows times', () => {
  expect(showTime(83.4567)).toBe('1:23.457')
  expect(showTime(undefined)).toBe('')
  expect([readTime('1:23.457'), readTime('83,4'), readTime('0:05'), readTime('x'), readTime('')]).toEqual([83.457, 83.4, 5, undefined, undefined])
})
