import { describe, expect, it } from 'vitest'
import { buildLyrics, lyricOffset } from './load'

const base = { found: true, stored: true, offsetMs: 0, instrumental: false }

describe('buildLyrics', () => {
  it('merges translation and romaji by timestamp', () => {
    const ly = buildLyrics({
      ...base,
      format: 'lrc',
      content: '[00:01.00]夢ならば\n[00:05.00]どれほど',
      translation: '[00:01.02]如果是梦\n[00:05.00]该有多好',
      romaji: '[00:01.00]yume naraba',
    })!
    expect(ly.lines).toHaveLength(2)
    expect(ly.lines[0].translation).toBe('如果是梦')
    expect(ly.lines[1].translation).toBe('该有多好')
    expect(ly.lines[0].romanization).toBe('yume naraba')
    expect(ly.lines[1].romanization).toBeUndefined()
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
})
