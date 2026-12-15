import { describe, expect, it } from 'vitest'
import { guessFontMeta, readFontMeta } from './fontMeta'
import { cssFamily, isCustomFont } from './customFonts'
import { resolveFont } from './fonts'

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
    })
  })

  it('reads WOFF with the typographic family and an italic style name', async () => {
    const name = nameTable([
      [3, 1, 0x0409, 1, 'Foo Light'],
      [3, 1, 0x0409, 16, 'Foo'],
      [3, 1, 0x0409, 17, 'Light Italic'],
      [3, 1, 0x0409, 3, 'x'.repeat(400)], // ignored, but makes the table worth compressing
    ])
    expect(await readFontMeta(await woff({ name, 'OS/2': os2(300) }))).toEqual({ family: 'Foo', weight: 300, italic: true })
  })

  it('refuses what is not a font', async () => {
    expect(await readFontMeta(new TextEncoder().encode('hello, not a font').buffer)).toBeNull()
    expect(await readFontMeta(new ArrayBuffer(4))).toBeNull()
  })

  it('guesses from file names', () => {
    expect(guessFontMeta('SourceHanSans-BoldItalic.woff2')).toEqual({ family: 'SourceHanSans', weight: 700, italic: true })
    expect(guessFontMeta('My_Font.woff2')).toEqual({ family: 'My Font', weight: 400, italic: false })
    expect(guessFontMeta('Noto-Sans-CJK.otf')).toEqual({ family: 'Noto-Sans-CJK', weight: 400, italic: false })
  })
})

describe('font ids', () => {
  it('tells custom fonts apart and gives them stable CSS names', () => {
    expect(isCustomFont('srv:Brand Sans')).toBe(true)
    expect(isCustomFont('local:Mine')).toBe(true)
    expect(isCustomFont('sans')).toBe(false)
    expect(cssFamily('srv:Brand Sans')).toBe(cssFamily('srv:Brand Sans'))
    expect(cssFamily('srv:Brand Sans')).not.toBe(cssFamily('local:Brand Sans'))
    expect(cssFamily('srv:"; }')).toMatch(/^liner-font-[0-9a-z]+$/)
  })

  it('falls back to the style font for unknown and custom fonts', () => {
    const apple = resolveFont('auto', 'apple')
    expect(resolveFont('gone' as never, 'apple')).toBe(apple)
    expect(resolveFont('kaku', 'apple')).toMatch(/^"Zen Kaku Gothic New"/)
    expect(resolveFont('srv:Brand', 'apple')).toBe(`"${cssFamily('srv:Brand')}", ${apple}`)
  })
})
