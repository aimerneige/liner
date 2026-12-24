import { describe, expect, it } from 'vitest'
import { guessFontMeta, readFontMeta } from './fontMeta'
import { cmapLookup, detectLang } from './fontLang'
import { cssFamily, isCustomFont } from './customFonts'
import { FONTS, STYLE_FONT, fontFamilies, resolveFont, styleFaceNames } from './fonts'
import { isShipped } from './webFonts'

// not an import: the web client is also type-checked where the server is absent (Dockerfile)
const [catalog] = Object.values(
  import.meta.glob<{ family: string }[]>('../../../../server/internal/webfonts/catalog.json', { eager: true, import: 'default' }),
)

type Rec = [platform: number, encoding: number, lang: number, id: number, s: string]

function u16(n: number) {
  return [n >> 8, n & 0xff]
}
function u32(n: number) {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]
}

function nameTable(recs: Rec[]) {
  const strs: number[] = []
  const head = [...u16(0), ...u16(recs.length), ...u16(6 + 12 * recs.length)]
  for (const [p, e, l, id, s] of recs) {
    const b = p === 1 ? [...s].map((c) => c.charCodeAt(0)) : [...s].flatMap((c) => u16(c.charCodeAt(0)))
    head.push(...u16(p), ...u16(e), ...u16(l), ...u16(id), ...u16(b.length), ...u16(strs.length))
    strs.push(...b)
  }
  return [...head, ...strs]
}

function os2(weight: number, italic = false) {
  const t = new Array(96).fill(0)
  t.splice(4, 2, ...u16(weight))
  if (italic) t.splice(62, 2, ...u16(1))
  return t
}

function sfnt(tables: Record<string, number[]>) {
  const tags = Object.keys(tables)
  const out = [0, 1, 0, 0, ...u16(tags.length), 0, 0, 0, 0, 0, 0]
  let off = 12 + 16 * tags.length
  const body: number[] = []
  for (const tag of tags) {
    out.push(...[...tag].map((c) => c.charCodeAt(0)), ...u32(0), ...u32(off + body.length), ...u32(tables[tag].length))
    body.push(...tables[tag])
  }
  return new Uint8Array([...out, ...body]).buffer
}

async function deflate(b: number[]) {
  const stream = new Response(Uint8Array.from(b)).body!.pipeThrough(new CompressionStream('deflate'))
  return [...new Uint8Array(await new Response(stream).arrayBuffer())]
}

async function woff(tables: Record<string, number[]>) {
  const tags = Object.keys(tables)
  const out = [...'wOFF'].map((c) => c.charCodeAt(0)).concat(new Array(40).fill(0))
  out.splice(12, 2, ...u16(tags.length))
  const body: number[] = []
  const off = 44 + 20 * tags.length
  for (const tag of tags) {
    let data = await deflate(tables[tag])
    if (data.length >= tables[tag].length) data = tables[tag]
    out.push(...[...tag].map((c) => c.charCodeAt(0)), ...u32(off + body.length), ...u32(data.length), ...u32(tables[tag].length), ...u32(0))
    body.push(...data)
  }
  return new Uint8Array([...out, ...body]).buffer
}

describe('font files', () => {
  it('reads English and CJK family names, weight and style', async () => {
    const name = nameTable([
      [1, 0, 0, 1, 'Mac Name'],
      [3, 1, 0x0409, 1, 'FZ LanTing Hei'],
      [3, 1, 0x0804, 1, '方正兰亭黑'],
      [3, 1, 0x0409, 2, 'Bold'],
    ])
    expect(await readFontMeta(sfnt({ name, 'OS/2': os2(700) }))).toEqual({
      family: 'FZ LanTing Hei',
      localFamily: '方正兰亭黑',
      weight: 700,
      italic: false,
      lang: 'zh-Hans',
    })
  })

  it('reads WOFF with the typographic family and an italic style name', async () => {
    const name = nameTable([
      [3, 1, 0x0409, 1, 'Foo Light'],
      [3, 1, 0x0409, 16, 'Foo'],
      [3, 1, 0x0409, 17, 'Light Italic'],
      [3, 1, 0x0409, 3, 'x'.repeat(400)], // ignored, but makes the table worth compressing
    ])
    expect(await readFontMeta(await woff({ name, 'OS/2': os2(300) }))).toEqual({ family: 'Foo', weight: 300, italic: true, lang: 'other' })
  })

  it('refuses what is not a font', async () => {
    expect(await readFontMeta(new TextEncoder().encode('hello, not a font').buffer)).toBeNull()
    expect(await readFontMeta(new ArrayBuffer(4))).toBeNull()
  })

  it('guesses from file names', () => {
    expect(guessFontMeta('SourceHanSans-BoldItalic.woff2')).toEqual({ family: 'SourceHanSans', weight: 700, italic: true, lang: 'other' })
    expect(guessFontMeta('My_Font.woff2')).toEqual({ family: 'My Font', weight: 400, italic: false, lang: 'other' })
    expect(guessFontMeta('Noto-Sans-CJK.otf')).toEqual({ family: 'Noto-Sans-CJK', weight: 400, italic: false, lang: 'other' })
    expect(guessFontMeta('NotoSansTC-Bold.woff2').lang).toBe('zh-Hant')
    expect(guessFontMeta('汉仪文黑-85W.woff2').lang).toBe('zh-Hans')
  })
})

/** a format 12 cmap mapping each character to a glyph of its own */
function cmap12(chars: string) {
  const cps = [...new Set([...chars].map((c) => c.codePointAt(0)!))].sort((a, b) => a - b)
  const sub = [...u16(12), 0, 0, ...u32(16 + cps.length * 12), ...u32(0), ...u32(cps.length)]
  cps.forEach((cp, i) => sub.push(...u32(cp), ...u32(cp), ...u32(i + 1)))
  return [...u16(0), ...u16(1), ...u16(3), ...u16(10), ...u32(12), ...sub]
}

/** a format 4 cmap, one segment a character */
function cmap4(chars: string) {
  const cps = [...new Set([...chars].map((c) => c.charCodeAt(0)))].sort((a, b) => a - b)
  const segs = cps.length + 1
  const ends = [...cps, 0xffff]
  const deltas = [...cps.map((cp, i) => (i + 1 - cp) & 0xffff), 1]
  const sub = [...u16(4), ...u16(16 + segs * 8), ...u16(0), ...u16(segs * 2), 0, 0, 0, 0, 0, 0]
  sub.push(...ends.flatMap(u16), 0, 0, ...ends.flatMap(u16), ...deltas.flatMap(u16), ...new Array(segs * 2).fill(0))
  return [...u16(0), ...u16(1), ...u16(3), ...u16(1), ...u32(12), ...sub]
}

const view = (b: number[]) => new DataView(Uint8Array.from(b).buffer)
const HANS = '们这说时让么东车门间'
const HANT = '們妳嗎啦喔'
const KANA = 'あいうえおかきくけこアイウエオ'
const HANGUL = '가나다라마바사아자차한글'
const HAN = '一人大中日月水火山天'
const LATIN = 'AEIOUaeiou'

describe('font languages', () => {
  it('reads cmap formats 4 and 12', () => {
    for (const has of [cmapLookup(view(cmap4('Aあ们'))), cmapLookup(view(cmap12('Aあ们𠀀')))]) {
      expect(has).toBeDefined()
      expect([...'Aあ们'].every((c) => has!(c.codePointAt(0)!))).toBe(true)
      expect([...'Bい們'].some((c) => has!(c.codePointAt(0)!))).toBe(false)
    }
    expect(cmapLookup(view([0, 0, 0, 5]))).toBeUndefined()
  })

  it('files a font by its name, names, code pages and characters', () => {
    const cover = (s: string) => cmapLookup(view(cmap12(s)))
    expect(detectLang({ names: 'Noto Sans CJK JP', nameLangs: ['zh-Hans'], has: cover(HANS) })).toBe('ja')
    expect(detectLang({ names: 'SourceHanSerifKR' })).toBe('ko')
    expect(detectLang({ names: 'SCRIPTINA JPop', has: cover(LATIN) })).toBe('latin')
    expect(detectLang({ names: 'Hiragino', nameLangs: ['ja'], has: cover(HANS + KANA) })).toBe('ja')
    expect(detectLang({ names: 'X', nameLangs: ['zh-Hans', 'ja'], codePages: ['zh-Hant'] })).toBe('zh-Hant')
    expect(detectLang({ names: 'X', has: cover(HANS + KANA + LATIN) })).toBe('zh-Hans')
    expect(detectLang({ names: 'X', has: cover(HANGUL + KANA + HAN) })).toBe('ko')
    expect(detectLang({ names: 'X', has: cover(HANT + KANA + HAN) })).toBe('zh-Hant')
    expect(detectLang({ names: 'X', has: cover(KANA + HAN + LATIN) })).toBe('ja')
    expect(detectLang({ names: 'X', has: cover(LATIN) })).toBe('latin')
    expect(detectLang({ names: 'X', has: cover('★☆') })).toBe('other')
    expect(detectLang({ names: '方正兰亭黑' })).toBe('zh-Hans')
    expect(detectLang({ names: 'Inter' })).toBe('other')
  })

  it('reads the language from a font file', async () => {
    const name = nameTable([[3, 1, 0x0409, 1, 'Plain']])
    expect((await readFontMeta(sfnt({ name, cmap: cmap4(KANA + HAN) })))?.lang).toBe('ja')
  })
})

describe('font ids', () => {
  it('tells custom fonts apart and gives them stable CSS names', () => {
    expect(isCustomFont('srv:Brand Sans')).toBe(true)
    expect(isCustomFont('local:Mine')).toBe(true)
    expect(isCustomFont('sans')).toBe(false)
    expect(cssFamily('srv:Brand Sans')).toBe('liner-font-1ijd0g')
    expect(cssFamily('srv:Brand Sans')).not.toBe(cssFamily('local:Brand Sans'))
    expect(cssFamily('srv:"; }')).toMatch(/^liner-font-[0-9a-z]+$/)
  })

  it('falls back to the style font for unknown and custom fonts', () => {
    const apple = resolveFont('auto', 'apple')
    expect(resolveFont('gone' as never, 'apple')).toBe(apple)
    expect(resolveFont('kaku', 'apple')).toMatch(/^"Zen Kaku Gothic New"/)
    expect(resolveFont('srv:Brand', 'apple')).toBe(`"${cssFamily('srv:Brand')}", ${apple}`)
    // HoYoverse scripts only have Latin letters: the style's font shows the rest
    expect(resolveFont('hoyoTeyvat', 'apple')).toBe(`"Liner HoYo Teyvat Black", ${apple}`)
  })
})

describe('web fonts', () => {
  it('has files for every family a font or style asks for', () => {
    const families = new Set<string>()
    for (const def of Object.values(FONTS)) for (const f of def.families ?? []) families.add(f)
    for (const style of Object.keys(STYLE_FONT) as (keyof typeof STYLE_FONT)[])
      for (const lang of ['zh-Hans', 'zh-Hant', 'ja', 'ko', 'en'] as const) for (const f of styleFaceNames(style, lang)) families.add(f)
    expect(families.size).toBeGreaterThan(30)
    const downloads = catalog.map((f) => f.family)
    expect([...families].filter((f) => !isShipped(f) && !downloads.includes(f))).toEqual([])
    // and none is in both, or downloaded for nothing
    expect(downloads.filter((f) => isShipped(f) || !families.has(f))).toEqual([])
  })

  it('knows which fonts a choice needs', () => {
    expect(fontFamilies('auto', 'apple', 'ja')).toEqual(['Noto Sans JP', 'Inter'])
    expect(fontFamilies('auto', 'apple', 'en')).toEqual(['Inter'])
    expect(fontFamilies('auto', 'apple', null)).toEqual(['Inter'])
    // other languages' fonts only fill in
    expect(fontFamilies('sans', 'apple', 'zh-Hans')).toEqual(['Inter', 'Noto Sans SC'])
    expect(fontFamilies('mincho', 'apple', 'ko')).toEqual(['Shippori Mincho'])
    expect(fontFamilies('klee', 'apple', 'ja')).toEqual(['Klee One', 'LXGW WenKai'])
    expect(fontFamilies('hoyoTeyvat', 'apple', 'ja')).toEqual([])
    expect(fontFamilies('srv:Brand', 'apple', 'ja')).toEqual([])
  })
})
