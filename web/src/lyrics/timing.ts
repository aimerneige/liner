import type { LyricsInput, LyricsPayload } from '../api/client'
import { lineAlignedLRC } from './ai'
import { buildLyrics, lineTag, lyricOffset } from './load'
import { isCJK, synthesizeWords, tokenize } from './text'
import type { Agent, LyricMeta, VocalPart, Word } from './types'

/**
 * The lyric as the timing editor changes it. All times are seconds of the
 * audio file itself: offsets are worked in on opening, so what is saved needs none.
 */
export interface TimedLine {
  id: number
  /** not timed yet if missing */
  start?: number
  /** missing: until the next line, or the end of the last word */
  end?: number
  text: string
  /** word timing; their texts joined are `text` */
  words?: Word[]
  agent?: Agent
  background?: VocalPart
  /** a translation inside the lyric file itself */
  inline?: string
  /** this line in each of the payload's translations */
  cells: string[]
  romaji: string
}

/** lines closer than this are read as one line and its translation */
const MIN_GAP = 0.021
const MIN_WORD = 0.03
const MIN_LINE = 0.1
/** how the parser ends a line that has no end of its own */
const MAX_LINE = 12
const LAST_LINE = 5

let ids = 0
const near = (a: number, b: number) => Math.abs(a - b) < 0.02
const ms = (t: number) => Math.max(0, Math.round(t * 1000) / 1000)
const joined = (words: readonly Word[]) => words.map((w) => w.text).join('')
const shiftWords = (words: readonly Word[], d: number) => words.map((w) => ({ ...w, start: ms(w.start + d), end: ms(w.end + d) }))

export const blankLine = (cells: number): TimedLine => ({ id: ++ids, text: '', cells: Array.from({ length: cells }, () => ''), romaji: '' })

/** `personalMs` is this listener's own offset, which is part of what they hear */
export function readTiming(p: LyricsPayload, duration: number, personalMs = 0): TimedLine[] {
  const base = buildLyrics(p, duration)
  if (!base) return []
  const plain = base.format === 'text'
  const offset = lyricOffset(p, base) + personalMs / 1000
  const own = buildLyrics({ ...p, romaji: undefined }, duration)!
  const trs = (p.translations ?? []).map((tr) => buildLyrics(p, duration, tr))
  return base.lines.map((l, i) => {
    const next = base.lines[i + 1]
    const auto = next ? near(l.end, next.start) || near(l.end, l.start + MAX_LINE) : near(l.end, l.start + LAST_LINE)
    const words = l.wordTimed ? shiftWords(l.words, -offset) : undefined
    if (words?.length) {
      words[0].text = words[0].text.trimStart()
      words[words.length - 1].text = words[words.length - 1].text.trimEnd()
    }
    return {
      id: ++ids,
      start: plain ? undefined : ms(l.start - offset),
      end: plain || (words?.length ? l.end - offset <= words[words.length - 1].end + 0.02 : auto) ? undefined : ms(l.end - offset),
      text: words?.length ? joined(words) : l.text,
      words: words?.length ? words : undefined,
      agent: l.agent,
      background: l.background && {
        ...l.background, start: ms(l.background.start - offset), end: ms(l.background.end - offset), words: shiftWords(l.background.words, -offset),
      },
      inline: own.lines[i]?.translation,
      cells: trs.map((tr) => tr?.lines[i]?.translation ?? ''),
      romaji: l.romanization ?? '',
    }
  })
}

/** when line i ends, given or not; undefined if it has no time */
export function lineEnd(lines: readonly TimedLine[], i: number): number | undefined {
  const l = lines[i]
  if (l.start === undefined) return undefined
  const last = l.words?.at(-1)?.end
  if (last !== undefined) return Math.max(last, l.end ?? 0)
  if (l.end !== undefined) return l.end
  const next = lines[i + 1]?.start
  return next !== undefined && next > l.start ? Math.min(next, l.start + MAX_LINE) : l.start + LAST_LINE
}

/** the line sung at t: the last to start by then, in time not in order */
export function lineAt(lines: readonly TimedLine[], t: number): number {
  let best = -1
  lines.forEach((l, i) => {
    if (l.start !== undefined && l.start <= t && (best < 0 || l.start >= lines[best].start!)) best = i
  })
  return best
}

export const untimed = (lines: readonly TimedLine[]) => lines.filter((l) => l.start === undefined && l.text.trim()).length

const replace = (lines: readonly TimedLine[], i: number, l: TimedLine) => lines.map((x, j) => (j === i ? l : x))

/** the whole line to another start, with its words, end and backing vocals */
export function moveLine(l: TimedLine, start: number): TimedLine {
  start = ms(start)
  if (l.start === undefined) return { ...l, start }
  const d = start - l.start
  return {
    ...l,
    start,
    end: l.end === undefined ? undefined : ms(l.end + d),
    words: l.words && shiftWords(l.words, d),
    background: l.background && { ...l.background, start: ms(l.background.start + d), end: ms(l.background.end + d), words: shiftWords(l.background.words, d) },
  }
}

export type Scope = 'line' | 'after' | 'all'
/** moves line i, it and all after it, or everything; nothing gets before 0 */
export function shiftLines(lines: readonly TimedLine[], i: number, scope: Scope, d: number): TimedLine[] {
  const hit = (j: number) => scope === 'all' || (scope === 'after' ? j >= i : j === i)
  const first = Math.min(...lines.filter((l, j) => hit(j) && l.start !== undefined).map((l) => l.start!))
  if (first === Infinity) return [...lines]
  d = Math.max(d, -first)
  return lines.map((l, j) => (hit(j) && l.start !== undefined ? moveLine(l, l.start + d) : l))
}

/** only the beginning of the line: the rest stays where it is */
export function setLineStart(lines: readonly TimedLine[], i: number, t: number): TimedLine[] {
  const l = lines[i]
  if (l.start === undefined) return replace(lines, i, moveLine(l, t))
  const words = l.words?.map((w) => ({ ...w }))
  const end = words ? words[0].end - MIN_WORD : lineEnd(lines, i)! - MIN_LINE
  const start = ms(Math.min(t, end))
  if (words) words[0].start = start
  return replace(lines, i, { ...l, start, words })
}

/** undefined gives the line no end of its own again */
export function setLineEnd(lines: readonly TimedLine[], i: number, t: number | undefined): TimedLine[] {
  const l = lines[i]
  if (l.start === undefined) return [...lines]
  if (t === undefined) return replace(lines, i, { ...l, end: undefined })
  const last = l.words?.at(-1)
  if (!last) return replace(lines, i, { ...l, end: ms(Math.max(t, l.start + MIN_LINE)) })
  return replace(lines, i, { ...l, end: undefined, words: [...l.words!.slice(0, -1), { ...last, end: ms(Math.max(t, last.start + MIN_WORD)) }] })
}

/** the border between word k and the one before; a pause between them stays one */
export function setWordStart(l: TimedLine, k: number, t: number): TimedLine {
  const words = l.words!.map((w) => ({ ...w }))
  const prev = words[k - 1]
  t = ms(Math.min(Math.max(t, prev ? prev.start + MIN_WORD : 0), words[k].end - MIN_WORD))
  if (prev && (near(prev.end, words[k].start) || prev.end > t)) prev.end = t
  words[k].start = t
  return { ...l, start: k === 0 ? t : l.start, words }
}

/** a line's words, for tapping one by one */
export const lineTokens = (l: TimedLine) => l.words?.map((w) => w.text) ?? tokenize(l.text)

/** Tapped where line i begins. */
export function tapLine(lines: readonly TimedLine[], i: number, t: number): TimedLine[] {
  const out = replace(lines, i, moveLine(lines[i], t))
  const prev = out[i - 1]
  // where the line before ended was about its old time
  if (prev && !prev.words && prev.end !== undefined && prev.end > t) out[i - 1] = { ...prev, end: undefined }
  // likewise this one's own end, if it now reaches into the next
  const next = out[i + 1]?.start
  if (!out[i].words && next !== undefined && next > t && (out[i].end ?? 0) > next) out[i] = { ...out[i], end: undefined }
  return out
}

/** Tapped where word k of line i begins; the words after it move along until they are tapped too. */
export function tapWord(lines: readonly TimedLine[], i: number, k: number, t: number): TimedLine[] {
  const l = lines[i]
  t = ms(t)
  // a guess for words without times, only until each is tapped
  const words = l.words?.map((w) => ({ ...w })) ?? tokenize(l.text).map((text, n) => ({ text, start: ms(t + (n - k) * 0.25), end: ms(t + (n - k + 1) * 0.25) }))
  if (!words[k]) return [...lines]
  if (k > 0) t = Math.max(t, ms(words[k - 1].start + MIN_WORD))
  const d = t - words[k].start
  const moved = [...words.slice(0, k), ...shiftWords(words.slice(k), d)]
  if (k > 0) moved[k - 1].end = t
  let out = replace(lines, i, { ...l, start: k === 0 || l.start === undefined ? moved[0].start : l.start, end: undefined, words: moved,
    background: k === 0 && l.start !== undefined ? moveLine(l, t).background : l.background })
  const prev = out[i - 1]
  const last = prev?.words?.at(-1)
  if (k === 0 && last && last.end > t && last.start < t) out = setLineEnd(out, i - 1, t)
  else if (k === 0 && prev && !prev.words && prev.end !== undefined && prev.end > t) out[i - 1] = { ...prev, end: undefined }
  return out
}

/** Tapped where the singing stops: ends the line being sung. */
export function tapEnd(lines: readonly TimedLine[], t: number): TimedLine[] | undefined {
  const i = lineAt(lines, t)
  if (i < 0) return undefined
  const last = lines[i].words?.at(-1)
  return last && t <= last.start ? undefined : setLineEnd(lines, i, t)
}

/** word times by the length of the words, to be put right by hand */
export function guessWords(lines: readonly TimedLine[], i: number): TimedLine[] {
  const l = lines[i]
  const end = lineEnd(lines, i)
  if (end === undefined || !l.text.trim()) return [...lines]
  const words = synthesizeWords(l.text, l.start!, end).map((w) => ({ ...w, start: ms(w.start), end: ms(w.end) }))
  return replace(lines, i, { ...l, end: undefined, words })
}
export const dropWords = (lines: readonly TimedLine[], i: number) => replace(lines, i, { ...lines[i], end: lineEnd(lines, i), words: undefined })

function spread(tokens: string[], from: number, to: number): Word[] {
  const total = tokens.reduce((n, x) => n + (x.trim().length || 1), 0)
  let t = from
  return tokens.map((text) => {
    const start = t
    t += ((to - from) * (text.trim().length || 1)) / total
    return { text, start: ms(start), end: ms(t) }
  })
}

/** Other words in the line: those still there keep their times, new ones share those of the words they replace. */
export function setText(l: TimedLine, text: string): TimedLine {
  if (!l.words?.length || l.text === text) return { ...l, text }
  const old = l.words
  let a = 0
  let at = 0
  while (a < old.length && text.startsWith(old[a].text, at)) at += old[a++].text.length
  let b = old.length
  let to = text.length
  while (b > a && to - old[b - 1].text.length >= at && text.slice(at, to).endsWith(old[b - 1].text)) to -= old[--b].text.length
  if (a === b && at < to) {
    // only added to: a neighbour gives some of its time
    if (a > 0) at -= old[--a].text.length
    else to += old[b++].text.length
  }
  const mid = at < to ? spread(tokenize(text.slice(at, to)), old[a].start, old[b - 1].end) : []
  const words = [...old.slice(0, a), ...mid, ...old.slice(b)]
  return { ...l, text, words: words.length ? words : undefined }
}

const cut = (s: string, at: number) => [s.slice(0, at).trimEnd(), s.slice(at).trimStart()] as const

/** Two lines from line i, parted at a position in its text. The translation stays with the first. */
export function splitLine(lines: readonly TimedLine[], i: number, at: number): TimedLine[] {
  const l = lines[i]
  const [text, rest] = cut(l.text, at)
  const second: TimedLine = { ...blankLine(l.cells.length), text: rest, agent: l.agent }
  let first: TimedLine = { ...l, text }
  if (l.words) {
    const left: Word[] = []
    const right: Word[] = []
    let n = 0
    for (const w of l.words) {
      const k = at - n
      n += w.text.length
      if (k >= w.text.length) left.push(w)
      else if (k <= 0) right.push(w)
      else {
        const mid = ms(w.start + ((w.end - w.start) * k) / w.text.length)
        left.push({ ...w, text: w.text.slice(0, k), end: mid })
        right.push({ ...w, text: w.text.slice(k), start: mid })
      }
    }
    first = { ...first, end: undefined, words: trimmed(left) }
    second.words = trimmed(right)
    second.start = second.words?.[0].start ?? l.words.at(-1)!.end
    second.end = right.length ? l.end : undefined
  } else if (l.start !== undefined) {
    const end = lineEnd(lines, i)!
    second.start = ms(l.start + (end - l.start) * (l.text.length ? at / l.text.length : 1))
    second.end = l.end
    first.end = undefined
    if (second.start - l.start < MIN_LINE) second.start = ms(l.start + MIN_LINE)
    if (second.end !== undefined && second.end <= second.start) second.end = undefined
  }
  return [...lines.slice(0, i), first, second, ...lines.slice(i + 1)]
}

/** without space at either end, like the line's text */
function trimmed(words: Word[]): Word[] | undefined {
  const out = words.map((w) => ({ ...w }))
  while (out.length && !out[0].text.trim()) out.shift()
  while (out.length && !out[out.length - 1].text.trim()) out.pop()
  if (!out.length) return undefined
  out[0].text = out[0].text.trimStart()
  out[out.length - 1].text = out[out.length - 1].text.trimEnd()
  return out
}

const glue = (a: string, b: string) => (a && b && !(isCJK(a.at(-1)!) && isCJK(b[0])) ? ' ' : '')
const join = (a: string, b: string) => a + glue(a, b) + b

/** line i at the end of the one before */
export function mergeLines(lines: readonly TimedLine[], i: number): TimedLine[] {
  const a = lines[i - 1]
  const b = lines[i]
  if (!a || !b) return [...lines]
  const space = glue(a.text, b.text)
  let words: Word[] | undefined
  if (a.words && b.words) words = [...a.words.slice(0, -1), { ...a.words.at(-1)!, text: a.words.at(-1)!.text + space }, ...b.words]
  else if (!b.text) words = a.words
  else if (!a.text) words = b.words
  const end = words ? undefined : b.start === undefined ? a.end : b.end
  const merged: TimedLine = {
    ...a,
    start: a.start ?? b.start,
    end,
    text: a.text + space + b.text,
    words,
    background: a.background ?? b.background,
    inline: a.inline || b.inline ? join(a.inline ?? '', b.inline ?? '') : undefined,
    cells: a.cells.map((c, k) => join(c, b.cells[k])),
    romaji: a.romaji && b.romaji ? `${a.romaji} ${b.romaji}` : a.romaji || b.romaji,
  }
  return [...lines.slice(0, i - 1), merged, ...lines.slice(i + 1)]
}

/** gives lines without a time one evenly between their neighbours */
export function fillTimes(lines: readonly TimedLine[], duration: number): TimedLine[] {
  const out = [...lines]
  for (let i = 0; i < out.length; i++) {
    if (out[i].start !== undefined) continue
    let j = i
    while (j < out.length && out[j].start === undefined) j++
    const from = i ? out[i - 1].start! : 0
    const to = Math.max(out[j]?.start ?? (duration > from ? duration : 0), from)
    // without room between them, keep the order at least
    const step = Math.max((to - from) / (j - i + 1), MIN_GAP)
    for (let k = i; k < j; k++) out[k] = { ...out[k], start: ms(from + step * (k - i + 1)) }
  }
  return out
}

const AGENT: Record<Agent, string> = { v1: 'v1:', v2: 'v2:', both: 'D:' }
const wordTag = (t: number) => `<${lineTag(t).slice(1, -1)}>`

function wordBody(words: readonly Word[], end?: number) {
  let out = ''
  words.forEach((w, i) => {
    out += wordTag(w.start) + w.text
    const next = words[i + 1]
    if (!next || next.start > w.end + 0.001) out += wordTag(w.end)
  })
  const last = words.at(-1)!.end
  return end !== undefined && end > last + 0.02 ? out + wordTag(end) : out
}

/** what to save: LRC, enhanced if any line has word times. Every line needs a time (fillTimes). */
export function writeTiming(source: readonly TimedLine[], p: LyricsPayload, duration = 0): Pick<LyricsInput, 'content' | 'format' | 'translations' | 'romaji' | 'offsetMs'> {
  const lines = source.filter((l) => l.text.trim()).sort((a, b) => a.start! - b.start!)
  // voices that begin together would be read as a line and its translation
  let last = -1
  const starts = lines.map((l) => (last = Math.max(ms(l.start!), last < 0 ? 0 : ms(last + MIN_GAP))))
  const rows: string[] = []
  const meta: LyricMeta = buildLyrics(p, duration)?.meta ?? {}
  for (const [tag, value] of [['ti', meta.title], ['ar', meta.artist], ['al', meta.album], ['by', meta.by]]) if (value) rows.push(`[${tag}:${value}]`)
  lines.forEach((l, i) => {
    const tag = lineTag(starts[i])
    rows.push(tag + (l.agent ? AGENT[l.agent] : '') + (l.words ? wordBody(l.words, l.end) : l.text.trim()))
    const bg = l.background
    if (bg) rows.push(`[bg:${bg.words.some((w) => w.end > w.start) ? wordBody(bg.words) : bg.text}]`)
    if (l.inline) rows.push(tag + l.inline)
    // an empty line ends the one before it
    if (!l.words && l.end !== undefined && (i + 1 === lines.length || l.end < starts[i + 1] - MIN_GAP)) rows.push(lineTag(l.end))
  })
  const timed = { lines: starts.map((start) => ({ start })) }
  // what matched no line is not lost for it
  const aligned = (texts: string[], before = '') => (texts.some((x) => x.trim()) ? lineAlignedLRC(timed, texts) : before)
  return {
    content: rows.join('\n'),
    format: lines.some((l) => l.words) ? 'elrc' : 'lrc',
    translations: (p.translations ?? []).map((tr, k) => ({ lang: tr.lang, ai: !!tr.ai, content: aligned(lines.map((l) => l.cells[k]), tr.content) })),
    romaji: aligned(lines.map((l) => l.romaji), p.romaji),
    offsetMs: 0,
  }
}

/** "1:23.456" */
export function showTime(t: number | undefined): string {
  if (t === undefined) return ''
  const n = Math.round(t * 1000)
  return `${Math.floor(n / 60000)}:${String(Math.floor(n / 1000) % 60).padStart(2, '0')}.${String(n % 1000).padStart(3, '0')}`
}
/** seconds from "1:23.456" or "83.456"; undefined if it is no time */
export function readTime(s: string): number | undefined {
  const m = s.trim().replace(',', '.').match(/^(?:(\d{1,3}):)?(\d{1,4}(?:\.\d+)?)$/)
  return m ? ms(Number(m[1] ?? 0) * 60 + Number(m[2])) : undefined
}
