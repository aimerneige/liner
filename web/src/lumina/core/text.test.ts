import { expect, it } from 'vitest'
import { detectLang, fmtTimePrecise, graphemes, panguSpace, synthesizeWords, tokenize } from './text'

it('splits a line into Chinese characters and Latin words, losing nothing', () => {
  const cases: [string, string[]][] = [
    ['Hello big world', ['Hello ', 'big ', 'world']],
    ['你好，世界!', ['你', '好，', '世', '界!']],
    ["I'm 好 ok", ["I'm ", '好 ', 'ok']],
    ['(你)', ['(', '你)']],
    ['', []],
  ]
  for (const [text, tokens] of cases) {
    expect(tokenize(text), text).toEqual(tokens)
    expect(tokenize(text).join('')).toBe(text)
  }
})

it('tells the script of a line', () => {
  const lines = { 夢ならば: 'ja', 사랑: 'ko', 你好: 'zh', '你好 baby': 'mixed', 'la la': 'en' }
  for (const [text, lang] of Object.entries(lines)) expect(detectLang(text), text).toBe(lang)
})

it('shares out the time of a line among its words, longer ones getting more', () => {
  const [a, b] = synthesizeWords('你好', 10, 20)
  expect([a.start, a.end, b.start, b.end].map((t) => +t.toFixed(3))).toEqual([10, 10.6, 10.6, 11.2])
  const words = synthesizeWords('I wonder', 0, 1)
  expect(words[1].end - words[1].start).toBeGreaterThan(words[0].end - words[0].start)
  expect(words[1].end).toBeCloseTo(0.92)
  expect(synthesizeWords('', 0, 1)).toEqual([])
})

it('formats text and times', () => {
  expect(panguSpace('用Vue写3个')).toBe('用\u2009Vue\u2009写\u20093\u2009个') // thin spaces
  expect([fmtTimePrecise(61.5), fmtTimePrecise(-1.25)]).toEqual(['01:01.50', '-00:01.25'])
  expect(graphemes('👨‍👩‍👧é')).toHaveLength(2)
})
