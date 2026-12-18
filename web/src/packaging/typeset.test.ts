import { describe, expect, it } from 'vitest'
import { clip, fit, textWidth, trackList, vertical, wrap } from './typeset'

const tracks = (count: number, title = 'A Long Way From Home', disc = 1) =>
  Array.from({ length: count }, (_, i) => ({ id: `${disc}-${i}`, title: `${title} ${i + 1}`, duration: '3:45' }))
const printed = (svg: string) => svg.match(/>\d+<\/text>/g)?.length ?? 0

describe('setting type', () => {
  it('counts full-width characters as wide and shortens only what does not fit', () => {
    expect(textWidth('夜明け', 10)).toBeGreaterThan(textWidth('abc', 10) * 1.5)
    expect(clip('Short', 10, 200)).toBe('Short')
    const cut = clip('残響散歌 '.repeat(8), 10, 120)
    expect(cut.endsWith('…')).toBe(true)
    expect(textWidth(cut, 10)).toBeLessThanOrEqual(120)
  })

  it('breaks Latin text between words and Japanese between characters, never before closing marks', () => {
    expect(wrap('Last Summer in the House', 10, 80, 4).every((line) => !line.startsWith(' ') && !line.endsWith(' '))).toBe(true)
    expect(wrap('Last Summer in the House', 10, 80, 4).join(' ')).toBe('Last Summer in the House')
    const lines = wrap('夜明けの歌、春の庭。', 10, 52, 4)
    expect(lines.join('')).toBe('夜明けの歌、春の庭。')
    expect(lines.length).toBeGreaterThan(1)
    for (const line of lines) expect(line).not.toMatch(/^[、。]/)
  })

  it('makes a title as large as it can be without cutting words', () => {
    expect(fit('Blue', 400, { max: 60, min: 20 })).toEqual({ size: 60, lines: ['Blue'] })
    const long = fit('The Complete Recordings of a Very Long Winter', 400, { max: 60, min: 20, lines: 2 })
    expect(long.size).toBeLessThan(60)
    expect(long.lines.join(' ')).toBe('The Complete Recordings of a Very Long Winter')
  })

  it('stacks full-width characters and turns the rest in a vertical column', () => {
    const svg = vertical('春の Live ー', 50, 100, 400, { max: 20, min: 10 })
    expect(svg.match(/<text x=/g)).toHaveLength(2)
    expect(svg).toContain('rotate(90)"> Live ')
    expect(svg).toContain('rotate(90)">ー')
    expect(svg).not.toContain('writing-mode')
  })
})

describe('track lists', () => {
  it('prints every track, in smaller type and more columns as they get more', () => {
    const few = trackList([{ id: 'a', tracks: tracks(8) }], 0, 0, 600, 400, { max: 14, min: 7 })
    const many = trackList([{ id: 'a', tracks: tracks(60) }], 0, 0, 600, 400, { max: 14, min: 7 })
    expect([few.columns, few.size, printed(few.svg)]).toEqual([1, 14, 8])
    expect(many.columns).toBeGreaterThan(1)
    expect(many.size).toBeLessThan(14)
    expect(printed(many.svg)).toBe(60)
    for (const list of [few, many]) {
      expect(list.height).toBeLessThanOrEqual(400)
      expect(list.width).toBeLessThanOrEqual(600)
    }
  })

  it('gives every disc of a set its own headed column when they fit', () => {
    const discs = [1, 2, 3].map((disc) => ({ id: String(disc), title: disc === 3 ? 'Live' : undefined, tracks: tracks(9, 'Song', disc) }))
    const list = trackList(discs, 0, 0, 620, 380, { max: 14, min: 7, columnPerDisc: true })
    expect(list.columns).toBe(3)
    for (const heading of ['Disc 1', 'Disc 2', 'Live']) expect(list.svg).toContain(`>${heading}<`)
  })

  it('says how many it had to leave out of a hopelessly small box', () => {
    const list = trackList([{ id: 'a', tracks: tracks(200) }], 0, 0, 300, 120, { max: 14, min: 9 })
    const left = Number(list.svg.match(/>\+ (\d+)</)?.[1])
    expect(printed(list.svg) + left).toBe(200)
  })

  it('draws nothing for an album without tracks', () => {
    expect(trackList([{ id: 'a', tracks: [] }], 0, 0, 300, 120, { max: 14, min: 9 }).svg).toBe('')
  })
})
