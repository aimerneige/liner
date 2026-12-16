/**
 * Reads the family, weight and style a font file declares, like the server's
 * internal/fonts does for its folder. TrueType / OpenType and WOFF; WOFF2 is
 * Brotli compressed and goes by its file name.
 */
import { cmapLookup, codePages, detectLang, windowsLang, type FontLang } from './fontLang'

export interface FontMeta {
  family: string
  /** Chinese, Japanese or Korean family name, when the file has one besides the English */
  localFamily?: string
  weight: number
  /** above weight for a variable font with a weight axis */
  weightMax?: number
  italic: boolean
  /** the language the font is made for */
  lang: FontLang
}

type Tables = Partial<Record<'name' | 'OS/2' | 'fvar' | 'cmap', DataView>>

const WANTED = new Set(['name', 'OS/2', 'fvar', 'cmap'])

const tag = (v: DataView, at: number) => String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3))

async function inflate(data: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Response(data as BodyInit).body!.pipeThrough(new DecompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function tables(buf: ArrayBuffer): Promise<Tables | null> {
  const v = new DataView(buf)
  if (v.byteLength < 12) return null
  const magic = tag(v, 0)
  const out: Tables = {}
  if (magic === 'wOFF') {
    if (v.byteLength < 44) return null
    const n = v.getUint16(12)
    for (let i = 0; i < n; i++) {
      const e = 44 + i * 20
      if (e + 20 > v.byteLength) return null
      const t = tag(v, e)
      if (!WANTED.has(t)) continue
      const off = v.getUint32(e + 4)
      const comp = v.getUint32(e + 8)
      const orig = v.getUint32(e + 12)
      if (off + comp > v.byteLength) return null
      let raw: Uint8Array = new Uint8Array(buf, off, comp)
      if (comp < orig) raw = await inflate(raw)
      out[t as keyof Tables] = new DataView(raw.buffer, raw.byteOffset, raw.byteLength)
    }
    return out
  }
  if (magic !== '\x00\x01\x00\x00' && magic !== 'OTTO' && magic !== 'true') return null
  const n = v.getUint16(4)
  for (let i = 0; i < n; i++) {
    const e = 12 + i * 16
    if (e + 16 > v.byteLength) return null
    const t = tag(v, e)
    if (!WANTED.has(t)) continue
    const off = v.getUint32(e + 8)
    const len = v.getUint32(e + 12)
    if (off + len > v.byteLength) return null
    out[t as keyof Tables] = new DataView(buf, off, len)
  }
  return out
}

/** Windows language ids with a CJK name, simplified Chinese first */
function cjkRank(lang: number) {
  if (lang === 0x0804 || lang === 0x1004) return 1
  if (lang === 0x0404 || lang === 0x0c04 || lang === 0x1404) return 2
  if (lang === 0x0411) return 3
  if (lang === 0x0412) return 4
  return 0
}

function names(t: DataView) {
  const english = new Map<number, { rank: number; s: string }>()
  const local = new Map<number, { rank: number; s: string }>()
  const langs = new Set<FontLang>()
  if (t.byteLength < 6) return { english, local, langs: [...langs] }
  const count = t.getUint16(2)
  const strOff = t.getUint16(4)
  const utf16 = new TextDecoder('utf-16be')
  for (let i = 0; i < count; i++) {
    const e = 6 + i * 12
    if (e + 12 > t.byteLength) break
    const platform = t.getUint16(e)
    const encoding = t.getUint16(e + 2)
    const lang = t.getUint16(e + 4)
    const id = t.getUint16(e + 6)
    const len = t.getUint16(e + 8)
    const off = strOff + t.getUint16(e + 10)
    if (![1, 2, 16, 17].includes(id) || off + len > t.byteLength) continue
    const wl = platform === 3 && (id === 1 || id === 16) ? windowsLang(lang) : ''
    if (wl) langs.add(wl)
    const raw = new Uint8Array(t.buffer, t.byteOffset + off, len)
    let s: string
    if (platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))) s = utf16.decode(raw)
    else if (platform === 1 && encoding === 0) s = String.fromCharCode(...raw)
    else continue
    s = s.trim()
    if (!s) continue
    const cjk = platform === 3 ? cjkRank(lang) : 0
    if (cjk) {
      const cur = local.get(id)
      if (!cur || cjk < cur.rank) local.set(id, { rank: cjk, s })
      continue
    }
    const rank = platform === 3 && lang === 0x0409 ? 0 : platform === 3 && (lang & 0xff) === 0x09 ? 1 : platform !== 3 ? 2 : 3
    const cur = english.get(id)
    if (!cur || rank < cur.rank) english.set(id, { rank, s })
  }
  return { english, local, langs: [...langs] }
}

export async function readFontMeta(buf: ArrayBuffer): Promise<FontMeta | null> {
  let t: Tables | null
  try {
    t = await tables(buf)
  } catch {
    return null
  }
  if (!t?.name) return null
  const { english, local, langs } = names(t.name)
  const first = (m: Map<number, { s: string }>, ...ids: number[]) => ids.map((id) => m.get(id)?.s).find(Boolean) ?? ''
  let family = first(english, 16, 1)
  let localFamily = first(local, 16, 1)
  if (!family) [family, localFamily] = [localFamily, '']
  if (!family) return null
  const sub = first(english, 17, 2).toLowerCase()
  const meta: FontMeta = { family, weight: 400, italic: /italic|oblique/.test(sub), lang: 'other' }
  if (localFamily && localFamily !== family) meta.localFamily = localFamily
  const os2 = t['OS/2']
  if (os2 && os2.byteLength >= 64) {
    const w = os2.getUint16(4)
    if (w >= 1 && w <= 1000) meta.weight = w
    if (os2.getUint16(62) & 1) meta.italic = true
  }
  const fvar = t.fvar
  if (fvar && fvar.byteLength >= 16) {
    const axes = fvar.getUint16(4)
    const n = fvar.getUint16(8)
    const size = fvar.getUint16(10)
    for (let i = 0; i < n && size >= 20; i++) {
      const e = axes + i * size
      if (e + 20 > fvar.byteLength) break
      if (tag(fvar, e) !== 'wght') continue
      const lo = fvar.getInt32(e + 4) >> 16
      const hi = fvar.getInt32(e + 12) >> 16
      if (lo >= 1 && hi <= 1000 && lo < hi) [meta.weight, meta.weightMax] = [lo, hi]
    }
  }
  meta.lang = detectLang({
    names: `${family} ${localFamily}`,
    nameLangs: langs,
    codePages: codePages(os2),
    has: cmapLookup(t.cmap),
  })
  return meta
}

const WEIGHTS: [string, number][] = [
  ['extralight', 200],
  ['ultralight', 200],
  ['semibold', 600],
  ['demibold', 600],
  ['extrabold', 800],
  ['ultrabold', 800],
  ['thin', 100],
  ['hairline', 100],
  ['light', 300],
  ['regular', 400],
  ['normal', 400],
  ['book', 400],
  ['medium', 500],
  ['bold', 700],
  ['black', 900],
  ['heavy', 900],
]

/** family and style from a file name such as "SourceHanSans-BoldItalic.woff2" */
export function guessFontMeta(fileName: string): FontMeta {
  const stem = fileName.replace(/\.[^.]+$/, '')
  const cut = Math.max(stem.lastIndexOf('-'), stem.lastIndexOf('_'))
  let family = cut > 0 ? stem.slice(0, cut) : stem
  let style = cut > 0 ? stem.slice(cut + 1).toLowerCase() : ''
  const italic = /italic|oblique/.test(style)
  style = style.replace(/italic|oblique/g, '')
  let weight = 400
  let known = style === '' && italic
  const hit = WEIGHTS.find(([k]) => style.includes(k))
  if (hit) [weight, known] = [hit[1], true]
  if (!known) family = stem
  return { family: family.replace(/_/g, ' ').trim() || stem, weight, italic, lang: detectLang({ names: stem }) }
}
