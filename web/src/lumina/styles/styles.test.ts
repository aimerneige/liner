import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, useStore } from '../core/store'
import { STYLE_FONT } from '../core/fonts'
import { lineWords } from '../core/text'
import { layoutFlaps } from './flaps'
import { STYLES, styleById } from './registry'

describe('lyric style selection', () => {
  afterEach(() => {
    useStore.setState({ settings: DEFAULT_SETTINGS })
    useStore.persist.clearStorage()
  })

  it('keeps the ten number keys and gives the CD player a separate shortcut', () => {
    expect(STYLES.map((s) => s.key).join('')).toEqual('1234567890C')
    expect(new Set(STYLES.map((s) => s.id)).size).toBe(STYLES.length)
    for (const style of STYLES) expect(STYLE_FONT[style.id]).toBeDefined()
  })

  it.each([
    ['neon', 'tide', '7'],
    ['zen', 'bloom', '9'],
    ['lab', 'station', '0'],
    ['vinyl', 'vinyl', '8'],
    ['cd', 'cd', 'C'],
  ])('restores %s in its previous slot without losing listener preferences', async (style, next, key) => {
    const prefs = { fontScale: 1.4, showRoman: false, offsets: { song: -135 }, accent: '#abc123' }
    localStorage.setItem(
      'lumina-settings',
      JSON.stringify({
        state: { settings: { ...prefs, style, labMode: 'liquid' } },
        version: 0,
      }),
    )
    await useStore.persist.rehydrate()
    const { settings } = useStore.getState()
    expect(settings).toEqual({ ...DEFAULT_SETTINGS, ...prefs, style: next })
    expect(styleById(settings.style).key).toBe(key)
  })
})

describe('station flap layout', () => {
  it('retains word timing indices and grapheme clusters across rows', () => {
    const words = [
      { text: '夜', start: 0, end: 1 },
      { text: 'écho 🎙️', start: 1, end: 4 },
    ]
    const { rows } = layoutFlaps(words, 310, 165, 1.6, true)
    const cells = rows.flat().filter((c) => c !== null)
    expect(cells.map((c) => c.char)).toEqual(['夜', 'é', 'c', 'h', 'o', '🎙️'])
    expect(cells.map((c) => c.word)).toEqual([0, 1, 1, 1, 1, 1])
  })

  it.each([
    [315, 98],
    [732, 127],
    [1200, 340],
  ])('fits a long verse into %dx%d without dropping letters', (w, h) => {
    const text = '直到最后的列车离开车站 we keep on dreaming until tomorrow'
    const { rows, columns, pitch, aspect } = layoutFlaps(lineWords(text, 0), w, h, 1.6, true)
    expect(rows.every((row) => row.length === columns)).toBe(true)
    expect(pitch * columns).toBeLessThanOrEqual(w + 0.01)
    expect(pitch * aspect * rows.length).toBeLessThanOrEqual(h + 0.01)
    expect(
      rows
        .flat()
        .map((tile) => tile?.char)
        .join(''),
    ).toEqual(text.replaceAll(' ', ''))
  })
})
