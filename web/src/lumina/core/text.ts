import type { LyricLine, Word } from './types'

const HAN = /[㐀-䶿一-鿿豈-﫿]/
const KANA = /[぀-ヿㇰ-ㇿｦ-ﾟ]/
const HANGUL = /[가-힯ᄀ-ᇿ]/
const LATIN = /[A-Za-zÀ-ɏ]/
const CJK_CHAR = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯ｦ-ﾟ]/
const PUNCT = /^[\s,.!?;:'"“”‘’、。，！？；：…—\-~～·()（）「」『』【】《》〈〉]+$/

export function detectLang(text: string): LyricLine['lang'] {
  const hasKana = KANA.test(text)
  const hasHan = HAN.test(text)
  const hasHangul = HANGUL.test(text)
  const hasLatin = LATIN.test(text)
  if (hasKana) return 'ja'
  if (hasHangul) return 'ko'
  if (hasHan && !hasLatin) return 'zh'
  if (hasHan && hasLatin) return 'mixed'
  return 'en'
}

export function langAttr(lang: LyricLine['lang']): string {
  switch (lang) {
    case 'zh':
    case 'mixed':
      return 'zh-CN'
    case 'ja':
      return 'ja'
    case 'ko':
      return 'ko'
    default:
      return 'en'
  }
}

export function isCJK(ch: string) {
  return CJK_CHAR.test(ch)
}

export function isPunct(s: string) {
  return PUNCT.test(s)
}

/** Split text into karaoke tokens: CJK per character, Latin per word (trailing spaces attached). */
export function tokenize(text: string): string[] {
  const tokens: string[] = []
  let buf = ''
  const flush = () => {
    if (buf) tokens.push(buf)
    buf = ''
  }
  for (const ch of Array.from(text)) {
    if (isCJK(ch)) {
      flush()
      tokens.push(ch)
    } else if (/\s/.test(ch)) {
      if (tokens.length && !buf) tokens[tokens.length - 1] += ch
      else {
        buf += ch
        flush()
      }
    } else if (isPunct(ch) && !buf && tokens.length) {
      // attach punctuation to previous token
      tokens[tokens.length - 1] += ch
    } else {
      buf += ch
    }
  }
  flush()
  return tokens.filter((t) => t.length)
}

function weightOf(tok: string) {
  const t = tok.trim()
  if (!t) return 0.15
  if (isPunct(t)) return 0.3
  if (isCJK(t[0])) return 1
  return Math.max(0.8, t.length * 0.42)
}

/** Tokenize a line-synced lyric without inventing fake per-word sweep timings. */
export function lineWords(text: string, start: number): Word[] {
  const tokens = tokenize(text)
  if (!tokens.length) return []
  return tokens.map((tok) => ({ text: tok, start, end: start }))
}

export function synthesizeWords(text: string, start: number, end: number): Word[] {
  const tokens = tokenize(text)
  if (!tokens.length) return []
  const dur = Math.max(0.2, end - start)
  // Sung lines rarely use the whole gap; sweep over ~92% of the duration, capped.
  const span = Math.min(dur * 0.92, Math.max(1.2, tokens.length * 0.55))
  const weights = tokens.map(weightOf)
  const total = weights.reduce((a, b) => a + b, 0) || 1
  let t = start
  return tokens.map((tok, i) => {
    const d = (weights[i] / total) * span
    const w = { text: tok, start: t, end: t + d }
    t += d
    return w
  })
}

/** Optionally insert hair-space between CJK and Latin characters (pangu spacing) */
export function panguSpace(text: string): string {
  return text.replace(/([぀-ヿ㐀-鿿])([A-Za-z0-9])/g, '$1 $2').replace(/([A-Za-z0-9])([぀-ヿ㐀-鿿])/g, '$1 $2')
}

export function fmtTime(sec: number) {
  if (!isFinite(sec) || sec < 0) sec = 0
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

export function fmtTimePrecise(sec: number) {
  const sign = sec < 0 ? '-' : ''
  sec = Math.abs(sec)
  const m = Math.floor(sec / 60)
  const s = (sec % 60).toFixed(2).padStart(5, '0')
  return `${sign}${m.toString().padStart(2, '0')}:${s}`
}

const segments =
  typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null
export const graphemes = (s: string) =>
  segments ? Array.from(segments.segment(s), (part) => part.segment) : Array.from(s)
