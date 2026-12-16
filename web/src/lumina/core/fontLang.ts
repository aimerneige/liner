/**
 * The language a font is made for, the way the server's internal/fonts
 * files its folder: what the name says first, then the language of its
 * local names, the code pages OS/2 claims, and last the characters it has.
 */
export const FONT_LANGS = ['zh-Hans', 'zh-Hant', 'ja', 'ko', 'latin', 'other'] as const
export type FontLang = (typeof FONT_LANGS)[number]

export function isFontLang(v: unknown): v is FontLang {
  return typeof v === 'string' && (FONT_LANGS as readonly string[]).includes(v)
}

// The Chinese sets are ones Japanese fonts lack: simplified forms, and
// traditional ones from Big5 that JIS leaves out. Chinese and Korean
// character sets carry kana, so kana come last.
const SAMPLES = {
  hans: '们这说时让么东车门间',
  hant: '們妳嗎啦喔',
  kana: 'あいうえおかきくけこアイウエオ',
  hangul: '가나다라마바사아자차한글',
  han: '一人大中日月水火山天',
  latin: 'AEIOUaeiou',
}

export interface LangHints {
  /** every family name of the font */
  names: string
  /** CJK languages the name table has family names in */
  nameLangs?: FontLang[]
  /** CJK languages OS/2 claims code pages for */
  codePages?: FontLang[]
  /** whether the font maps a character; absent when unknown */
  has?: (cp: number) => boolean
}

const TOKEN = /(?:^|[^A-Za-z]|[a-z])(SC|CN|GB|GBK|GB2312|Hans|TC|HK|TW|Hant|Big5|JP|KR)(?=$|[^A-Za-z]|[A-Z][a-z])/g

export function langFromName(names: string): FontLang | '' {
  for (const m of names.matchAll(TOKEN)) {
    switch (m[1]) {
      case 'TC':
      case 'HK':
      case 'TW':
      case 'Hant':
      case 'Big5':
        return 'zh-Hant'
      case 'JP':
        return 'ja'
      case 'KR':
        return 'ko'
      default:
        return 'zh-Hans'
    }
  }
  return ''
}

function langFromScript(names: string): FontLang | '' {
  let han = false
  for (const ch of names) {
    if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(ch)) return 'ja'
    if (/\p{Script=Hangul}/u.test(ch)) return 'ko'
    if (/\p{Script=Han}/u.test(ch)) han = true
  }
  return han ? 'zh-Hans' : ''
}

export function detectLang(h: LangHints): FontLang {
  const byName = langFromName(h.names)
  if (byName) return byName
  if (h.nameLangs?.length === 1) return h.nameLangs[0]
  if (h.codePages?.length === 1) return h.codePages[0]
  const has = h.has
  if (!has) return langFromScript(h.names) || 'other'
  const all = (s: string) => {
    const cps = [...s].map((c) => c.codePointAt(0)!)
    return cps.filter(has).length >= cps.length - 1 // one missing is still the script
  }
  if (all(SAMPLES.hans)) return 'zh-Hans'
  if (all(SAMPLES.hangul)) return 'ko'
  if (all(SAMPLES.hant)) return 'zh-Hant'
  if (all(SAMPLES.kana)) return 'ja'
  if (all(SAMPLES.han)) return 'zh-Hant'
  if (all(SAMPLES.latin)) return 'latin'
  return 'other'
}

/** the CJK language of a Windows name record */
export function windowsLang(lang: number): FontLang | '' {
  if (lang === 0x0804 || lang === 0x1004) return 'zh-Hans'
  if (lang === 0x0404 || lang === 0x0c04 || lang === 0x1404) return 'zh-Hant'
  if (lang === 0x0411) return 'ja'
  if (lang === 0x0412) return 'ko'
  return ''
}

export function codePages(os2: DataView | undefined): FontLang[] {
  if (!os2 || os2.byteLength < 86 || os2.getUint16(0) < 1) return []
  const bits = os2.getUint32(78)
  const out = new Set<FontLang>()
  const map: [number, FontLang][] = [
    [17, 'ja'],
    [18, 'zh-Hans'],
    [19, 'ko'],
    [20, 'zh-Hant'],
    [21, 'ko'],
  ]
  for (const [bit, l] of map) if (bits & (1 << bit)) out.add(l)
  return [...out]
}

/** the Unicode subtable of a cmap: format 12 when there is one, else 4 */
export function cmapLookup(t: DataView | undefined): ((cp: number) => boolean) | undefined {
  if (!t || t.byteLength < 4) return undefined
  const n = t.getUint16(2)
  let best: ((cp: number) => boolean) | undefined
  let bestRank = 0
  for (let i = 0; i < n; i++) {
    const e = 4 + i * 8
    if (e + 8 > t.byteLength) break
    const platform = t.getUint16(e)
    const encoding = t.getUint16(e + 2)
    const off = t.getUint32(e + 4)
    if (off + 4 > t.byteLength || !(platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10)))) continue
    const sub = new DataView(t.buffer, t.byteOffset + off, t.byteLength - off)
    const format = sub.getUint16(0)
    const f = format === 12 ? cmap12(sub) : format === 4 ? cmap4(sub) : undefined
    const rank = format === 12 ? 2 : 1
    if (f && rank > bestRank) [best, bestRank] = [f, rank]
  }
  return best
}

function cmap12(t: DataView) {
  if (t.byteLength < 16) return undefined
  const n = t.getUint32(12)
  if (16 + n * 12 > t.byteLength) return undefined
  return (c: number) => {
    let lo = 0
    let hi = n
    while (lo < hi) {
      const m = (lo + hi) >> 1
      const g = 16 + m * 12
      const start = t.getUint32(g)
      if (c < start) hi = m
      else if (c > t.getUint32(g + 4)) lo = m + 1
      else return t.getUint32(g + 8) + c - start !== 0
    }
    return false
  }
}

function cmap4(t: DataView) {
  if (t.byteLength < 14) return undefined
  const segs = t.getUint16(6) >> 1
  const ends = 14
  const starts = 16 + segs * 2
  const deltas = 16 + segs * 4
  const ranges = 16 + segs * 6
  if (ranges + segs * 2 > t.byteLength) return undefined
  const u16 = (at: number) => (at >= 0 && at + 2 <= t.byteLength ? t.getUint16(at) : 0)
  return (c: number) => {
    if (c > 0xffff) return false
    for (let i = 0; i < segs; i++) {
      if (c > u16(ends + i * 2)) continue
      const start = u16(starts + i * 2)
      if (c < start) return false
      const ro = u16(ranges + i * 2)
      if (ro === 0) return ((c + u16(deltas + i * 2)) & 0xffff) !== 0
      return u16(ranges + i * 2 + ro + (c - start) * 2) !== 0
    }
    return false
  }
}
