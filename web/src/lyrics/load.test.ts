import { describe, expect, it } from 'vitest'
import { wordProgress } from '../lumina/core/hooks'
import { buildLyrics, lyricOffset, tapSync } from './load'

const base = { found: true, stored: true, offsetMs: 0, instrumental: false }

describe('buildLyrics', () => {
  it('merges translation and romaji by timestamp', () => {
    const translation = { lang: 'zh-CN', content: '[00:01.02]如果是梦\n[00:05.00]该有多好' }
    const ly = buildLyrics({
      ...base,
      format: 'lrc',
      content: '[00:01.00]夢ならば\n[00:05.00]どれほど',
      translations: [translation],
      romaji: '[00:01.00]yume naraba',
    }, 0, translation)!
    expect(ly.lines).toHaveLength(2)
    expect(ly.lines[0].translation).toBe('如果是梦')
    expect(ly.lines[1].translation).toBe('该有多好')
    expect(ly.lines[0].romanization).toBe('yume naraba')
    expect(ly.lines[1].romanization).toBeUndefined()
  })

  it('keeps gaps in aligned translations and romaji even between closely spaced lines', () => {
    const content = '[00:01.23]<00:01.23>あ<00:01.37>お\n[00:01.57]空\n[00:03.00]光'
    const translation = { lang: 'zh-CN', content: '[00:01.230]蓝\n[00:01.570]\n[00:03.000]光芒' }
    const romaji = '[00:01.230]ao\n[00:01.570]\n[00:03.000]hikari'
    const ly = buildLyrics({ ...base, content, romaji }, 0, translation)!
    expect(ly.lines.map((l) => l.translation)).toEqual(['蓝', undefined, '光芒'])
    expect(ly.lines.map((l) => l.romanization)).toEqual(['ao', undefined, 'hikari'])
    expect(ly.lines[0].words.map((w) => w.start)).toEqual([1.23, 1.37])
  })

  it('shows a saved translation in place of the one inside the lyric file', () => {
    const content = '[00:01.00]Hello\n[00:01.00]你好'
    expect(buildLyrics({ ...base, content })!.lines[0].translation).toBe('你好')
    expect(buildLyrics({ ...base, content }, 0, { lang: 'ja', content: '[00:01.00]こんにちは' })!.lines[0].translation).toBe('こんにちは')
  })

  it('parses enhanced LRC word timing with a closing tag', () => {
    const ly = buildLyrics({ ...base, format: 'elrc', content: '[00:01.00]<00:01.00>hello <00:01.60>world<00:02.50>' })!
    expect(ly.hasWordTiming).toBe(true)
    expect(ly.lines[0].words.map((w) => w.text.trim())).toEqual(['hello', 'world'])
    expect(ly.lines[0].end).toBeCloseTo(2.5)
  })

  it('returns undefined when nothing was found', () => {
    expect(buildLyrics({ ...base, found: false })).toBeUndefined()
  })

  it('combines stored offset with the file offset tag', () => {
    const p = { ...base, format: 'lrc', content: '[offset:500]\n[00:01.00]x', offsetMs: 250 }
    expect(lyricOffset(p, buildLyrics(p))).toBeCloseTo(0.75)
  })

  it('highlights line-synced lyrics as a whole line without fake constant-speed word sweep', () => {
    const ly = buildLyrics({ ...base, format: 'lrc', content: '[00:01.00]hello world\n[00:05.00]next line' })!
    expect(ly.hasWordTiming).toBe(false)
    expect(ly.lines[0].wordTimed).toBe(false)
    for (const w of ly.lines[0].words) {
      expect(w.start).toBe(1)
      expect(w.end).toBe(1)
      expect(wordProgress(w, 0.99)).toBe(0)
      expect(wordProgress(w, 1.0)).toBe(1)
    }
  })

  it('parses NetEase YRC word-level timing accurately', () => {
    const yrc = '[0,0](0,0,0) 作词 : 唐恬\n[22310,4300](22310,2880,0)都 (25190,310,0)是(25500,290,0)(勇)'
    const ly = buildLyrics({ ...base, format: 'yrc', content: yrc })!
    expect(ly.hasWordTiming).toBe(true)
    expect(ly.lines[0].wordTimed).toBe(false)
    expect(ly.lines[1].wordTimed).toBe(true)
    expect(ly.lines[1].words).toEqual([
      { text: '都 ', start: 22.31, end: 25.19 },
      { text: '是', start: 25.19, end: 25.5 },
      { text: '(勇)', start: 25.5, end: 25.79 },
    ])
  })
})

describe('tapSync', () => {
  const lines = [{ start: 10 }, { start: 14 }]
  it('makes the nearest line start at the tap', () => {
    // lyric time after the change = now + delta
    expect(tapSync(lines, 9.4)).toEqual({ index: 0, deltaMs: 600 })
    expect(tapSync(lines, 14.5)).toEqual({ index: 1, deltaMs: -500 })
  })
  it('changes nothing when tapped again in time', () => {
    expect(tapSync(lines, 9.4 + 0.6)?.deltaMs).toBe(0)
  })
  it('ignores a tap far from every line', () => {
    expect(tapSync(lines, 3)).toBeUndefined()
  })
})
