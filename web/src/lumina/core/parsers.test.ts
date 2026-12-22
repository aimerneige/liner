import { describe, expect, it } from 'vitest'
import { detectLyricFormat, mergeTranslation, parseClock, parseLRC, parseLyrics, parsePlain, parseSRT, parseTTML, parseYRC } from './parsers'

const timed = (words: { text: string; start: number; end: number }[]) => words.map((w) => [w.text, w.start, w.end])

describe('LRC', () => {
  it('reads tags, repeated lines and the empty line that ends one', () => {
    const l = parseLRC('[ti:Song]\r\n[ar: Band ]\n[offset:-250]\n[00:01.00][00:10.00]la\n[00:05.00]\n[00:20:50]end\nno time')
    expect(l.meta).toEqual({ title: 'Song', artist: 'Band', offset: -0.25 })
    expect(l.lines.map((x) => [x.text, x.start, x.end])).toEqual([['la', 1, 5], ['la', 10, 20.5], ['end', 20.5, 25.5]])
    expect([l.format, l.hasWordTiming, l.hasTranslation]).toEqual(['lrc', false, false])
  })

  it('does not let a line stay up through a long break', () => {
    expect(parseLRC('[00:00.00]a\n[01:00.00]b').lines[0].end).toBe(12)
  })

  it('takes further lines at the same time as translation and romanization', () => {
    const l = parseLRC('[00:01.00]君\n[00:01.00]you\n[00:01.00]kimi\n[00:02.00]夢')
    expect(l.lines).toHaveLength(2)
    expect(l.lines[0]).toMatchObject({ text: '君', translation: 'you', romanization: 'kimi' })
    expect(l.hasTranslation).toBe(true)
  })

  it('reads word times, voices and background vocals', () => {
    const l = parseLRC('[00:01.00]v2: <00:01.00>Hel<00:01.50>lo <00:02.00>\n[bg: <00:02.10>(oh)<00:02.60>]')
    const [line] = l.lines
    expect([l.format, l.hasWordTiming, line.text, line.agent, line.end]).toEqual(['elrc', true, 'Hello', 'v2', 2])
    expect(timed(line.words)).toEqual([['Hel', 1, 1.5], ['lo ', 1.5, 2]])
    expect(line.background).toMatchObject({ text: 'oh', start: 2.1, end: 2.6 })
    expect(timed(line.background!.words)).toEqual([['oh', 2.1, 2.6]])
  })
})

it('reads the word times of NetEase and QQ Music', () => {
  const l = parseYRC('{"t":0,"c":[]}\n[1000,2000](1000,500,0)你(1500,500,0)好\n[4000,1000]he(4000,400)llo(4400,600)')
  expect(l.lines.map((x) => [x.text, x.start, x.end, x.wordTimed])).toEqual([['你好', 1, 3, true], ['hello', 4, 5, true]])
  expect(l.lines.map((x) => timed(x.words))).toEqual([[['你', 1, 1.5], ['好', 1.5, 2]], [['he', 4, 4.4], ['llo', 4.4, 5]]])
})

describe('TTML', () => {
  const tt = (body: string) => `<?xml version="1.0"?>
<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata" xmlns:itunes="http://music.apple.com/lyric-ttml-internal" itunes:timing="Word">
<head><metadata><ttm:title>Song</ttm:title><ttm:agent type="person" xml:id="v1"/><ttm:agent type="person" xml:id="v2"/><ttm:agent type="group" xml:id="v3"/>
<translations><translation><text for="L1">你好</text></translation></translations></metadata></head><body><div>${body}</div></body></tt>`

  it('reads words, voices, background vocals and translations', () => {
    const l = parseTTML(tt(`<p begin="1.0" end="3.0" ttm:agent="v2" itunes:key="L1"><span begin="1.0" end="1.5">Hel</span><span begin="1.5" end="2.0">lo</span> <span begin="2.0" end="2.5">you</span><span ttm:role="x-bg"><span begin="2.5" end="3.0">(ooh)</span></span></p>
<p begin="0:05.000" end="0:06.000" ttm:agent="v3">Plain<span ttm:role="x-translation">译</span></p>`))
    expect(l.meta.title).toBe('Song')
    const [a, b] = l.lines
    expect(a).toMatchObject({ text: 'Hello you', start: 1, end: 3, agent: 'v2', translation: '你好', wordTimed: true })
    expect(timed(a.words)).toEqual([['Hel', 1, 1.5], ['lo ', 1.5, 2], ['you', 2, 2.5]])
    expect(a.background).toMatchObject({ text: 'ooh', start: 2.5, end: 3 })
    expect(b).toMatchObject({ text: 'Plain', start: 5, end: 6, agent: 'both', translation: '译', wordTimed: false })
  })

  it('refuses a broken file', () => {
    expect(() => parseTTML('<tt><p begin="1">')).toThrow()
  })
})

it('reads subtitles', () => {
  const srt = parseSRT('1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>Hi</i> there\r\n你好\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\n')
  expect(srt.lines).toHaveLength(1)
  expect(srt.lines[0]).toMatchObject({ text: 'Hi there', translation: '你好', start: 1, end: 2.5 })
  const vtt = parseLyrics('a.vtt', 'WEBVTT\n\n00:01.000 --> 00:03.000\nHi <00:02.000>there')
  expect([vtt.format, vtt.lines[0].text]).toEqual(['vtt', 'Hi there'])
  expect(timed(vtt.lines[0].words)).toEqual([['Hi ', 1, 2], ['there', 2, 3]])
})

it('spreads lines without times over the song', () => {
  expect(parsePlain('one\n\n two ', 30).lines.map((l) => [l.text, l.start, l.end])).toEqual([['one', 5, 14], ['two', 15, 24]])
})

it('reads clocks in every notation', () => {
  const clocks = { '01:02.5': 62.5, '1:00:00': 3600, '00:00:01,250': 1.25, '500ms': 0.5, '12.3s': 12.3, '2m': 120, '1h': 3600, ' 7 ': 7 }
  for (const [text, seconds] of Object.entries(clocks)) expect(parseClock(text), text).toBeCloseTo(seconds, 9)
  expect(parseClock('')).toBeNaN()
})

it('tells formats by name or content', () => {
  const cases: [string, string, string][] = [
    ['a.ttml', '', 'ttml'], ['x', '<tt xmlns="x">', 'ttml'], ['x', 'WEBVTT\n', 'vtt'], ['a.SRT', '', 'srt'],
    ['x', '1\n00:00:01,000 --> 00:00:02,000\nhi', 'srt'], ['a.lrc', '[1000,20](1000,20,0)a', 'yrc'], ['x', '[ti:a]\n[00:01.00]a', 'lrc'], ['a.txt', 'just words', 'text'],
  ]
  for (const [name, src, format] of cases) expect(detectLyricFormat(name, src), src || name).toBe(format)
})

it('joins a translation to the nearest line', () => {
  const l = mergeTranslation(parseLRC('[00:01.00]a\n[00:02.00]b\n[00:09.00]c'), parseLRC('[00:01.30]A\n[00:01.90]B\n[00:05.00]X'))
  expect(l.lines.map((x) => x.translation)).toEqual(['A', 'B', undefined])
})
