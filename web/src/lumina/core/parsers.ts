import { t } from '../../i18n'
import type { Agent, LyricFormat, LyricLine, LyricMeta, Lyrics, VocalPart, Word } from './types'
import { detectLang, lineWords } from './text'

/* ------------------------------------------------------------------ */
/* helpers                                                            */
/* ------------------------------------------------------------------ */

interface RawLine {
  start: number
  end?: number
  text: string
  words?: Word[]
  translation?: string
  romanization?: string
  agent?: Agent
  background?: { text: string; words?: Word[]; start?: number; end?: number }
}

const MAX_LINE = 12

function finalize(raw: RawLine[], meta: LyricMeta, format: LyricFormat): Lyrics {
  const sorted = raw.filter((l) => l.text.trim() || l.words?.length).sort((a, b) => a.start - b.start)
  let hasWordTiming = false
  let hasTranslation = false
  const lines: LyricLine[] = sorted.map((l, i) => {
    const next = sorted[i + 1]
    let end = l.end
    if (end === undefined || !(end > l.start)) {
      const lastWordEnd = l.words?.length ? l.words[l.words.length - 1].end : undefined
      end = lastWordEnd && lastWordEnd > l.start ? lastWordEnd : next ? next.start : l.start + 5
      end = Math.min(end, l.start + MAX_LINE)
    }
    const wordTimed = !!l.words?.length
    if (wordTimed) hasWordTiming = true
    if (l.translation) hasTranslation = true
    const words = wordTimed ? l.words! : lineWords(l.text, l.start)
    let background: VocalPart | undefined
    if (l.background && l.background.text.trim()) {
      const bw = l.background.words?.map((w) => ({ ...w }))
      if (bw?.length) {
        bw[0].text = bw[0].text.replace(/^\s*[(（]/, '')
        bw[bw.length - 1].text = bw[bw.length - 1].text.replace(/[)）]\s*$/, '')
      }
      l.background = {
        ...l.background,
        words: bw?.filter((w) => w.text.length),
        text: l.background.text.trim().replace(/^[(（]|[)）]$/g, ''),
      }
      const bs = l.background.start ?? l.background.words?.[0]?.start ?? l.start
      const be = l.background.end ?? l.background.words?.at(-1)?.end ?? end
      background = {
        text: l.background.text,
        start: bs,
        end: be,
        words: l.background.words?.length ? l.background.words : lineWords(l.background.text, bs),
      }
    }
    return {
      id: i,
      start: l.start,
      end,
      text: l.text,
      words,
      wordTimed,
      translation: l.translation,
      romanization: l.romanization,
      agent: l.agent,
      background,
      lang: detectLang(l.text),
    }
  })
  return { format, lines, meta, hasWordTiming, hasTranslation }
}

/** parse "mm:ss.xx", "hh:mm:ss.xxx", "ss.xxx", "12.3s", "500ms" */
export function parseClock(s: string): number {
  s = s.trim()
  if (!s) return NaN
  if (/ms$/.test(s)) return parseFloat(s) / 1000
  if (/s$/.test(s) && !s.includes(':')) return parseFloat(s)
  if (/m$/.test(s) && !s.includes(':')) return parseFloat(s) * 60
  if (/h$/.test(s) && !s.includes(':')) return parseFloat(s) * 3600
  const parts = s.replace(',', '.').split(':')
  let sec = 0
  for (const p of parts) sec = sec * 60 + parseFloat(p)
  return sec
}

/* ------------------------------------------------------------------ */
/* LRC / Enhanced LRC / YRC / QRC                                      */
/* ------------------------------------------------------------------ */

const LINE_TAG = /\[(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g
const META_TAG = /^\[(ti|ar|al|by|offset|length|re|ve|au|#):(.*)\]\s*$/i
const WORD_TAG = /<(\d{1,3}):(\d{1,2}(?:[.:]\d{1,3})?)>/g

function tagToSec(m: string, s: string) {
  return parseInt(m, 10) * 60 + parseFloat(s.replace(':', '.'))
}

function parseEnhancedBody(body: string, lineStart: number): { text: string; words?: Word[]; end?: number } {
  WORD_TAG.lastIndex = 0
  if (!WORD_TAG.test(body)) return { text: body.trim() }
  WORD_TAG.lastIndex = 0
  const marks: { t: number; idx: number; len: number }[] = []
  let m: RegExpExecArray | null
  while ((m = WORD_TAG.exec(body))) marks.push({ t: tagToSec(m[1], m[2]), idx: m.index, len: m[0].length })
  const words: Word[] = []
  // text before first tag
  const lead = body.slice(0, marks[0].idx)
  if (lead.trim()) words.push({ text: lead, start: lineStart, end: marks[0].t })
  for (let i = 0; i < marks.length; i++) {
    const from = marks[i].idx + marks[i].len
    const to = i + 1 < marks.length ? marks[i + 1].idx : body.length
    const txt = body.slice(from, to)
    if (!txt) continue
    const next = marks[i + 1]
    const start = marks[i].t
    const end = next ? next.t : start + Math.max(0.3, txt.trim().length * 0.25)
    if (!txt.trim() && words.length) {
      words[words.length - 1].text += txt
      continue
    }
    words.push({ text: txt, start, end })
  }
  // fix overlapping / zero durations
  for (const w of words) if (w.end <= w.start) w.end = w.start + 0.05
  const end = marks.at(-1)!.t
  return {
    text: words
      .map((w) => w.text)
      .join('')
      .trim(),
    words,
    end: end > lineStart ? end : undefined,
  }
}

function parseAgentPrefix(body: string): { agent?: Agent; body: string } {
  const m = body.match(/^\s*(v1|v2|v1000|v2000|D|F|M)\s*:\s*/i)
  if (!m) return { body }
  const k = m[1].toLowerCase()
  const agent: Agent = k === 'v2' || k === 'v2000' || k === 'f' ? 'v2' : k === 'd' || k === 'v1000' ? 'both' : 'v1'
  return { agent, body: body.slice(m[0].length) }
}

export function parseLRC(src: string): Lyrics {
  const meta: LyricMeta = {}
  const raw: RawLine[] = []
  let enhanced = false
  for (const lineRaw of src.split(/\r?\n/)) {
    const line = lineRaw.trim()
    if (!line) continue
    const mm = line.match(META_TAG)
    if (mm) {
      const key = mm[1].toLowerCase()
      const val = mm[2].trim()
      if (key === 'ti') meta.title = val
      else if (key === 'ar') meta.artist = val
      else if (key === 'al') meta.album = val
      else if (key === 'by') meta.by = val
      else if (key === 'offset') meta.offset = (parseInt(val, 10) || 0) / 1000
      continue
    }
    // background vocal line: [bg: <..>text]
    const bg = line.match(/^\[bg:\s*(.*)\]$/i)
    if (bg && raw.length) {
      const prev = raw[raw.length - 1]
      const r = parseEnhancedBody(bg[1], prev.start)
      prev.background = { text: r.text.replace(/^\(|\)$/g, ''), words: r.words }
      continue
    }
    LINE_TAG.lastIndex = 0
    const times: number[] = []
    let last = 0
    let m: RegExpExecArray | null
    while ((m = LINE_TAG.exec(line)) && m.index === last) {
      times.push(tagToSec(m[1], m[2]))
      last = LINE_TAG.lastIndex
    }
    if (!times.length) continue
    const { agent, body } = parseAgentPrefix(line.slice(last))
    for (const t of times) {
      const r = parseEnhancedBody(body, t)
      if (r.words) enhanced = true
      raw.push({ start: t, text: r.text, words: r.words, end: r.end, agent })
    }
  }
  // Merge lines with identical timestamps → translation (and romanization if 3)
  raw.sort((a, b) => a.start - b.start)
  const merged: RawLine[] = []
  for (const l of raw) {
    const prev = merged[merged.length - 1]
    if (prev && Math.abs(prev.start - l.start) < 0.02 && l.text) {
      if (!prev.text) {
        Object.assign(prev, { text: l.text, words: l.words, end: l.end })
      } else if (!prev.translation) prev.translation = l.text
      else if (!prev.romanization) prev.romanization = l.text
      continue
    }
    merged.push(l)
  }
  // Drop empty "spacer" lines but keep them as end markers
  const withEnds: RawLine[] = []
  for (let i = 0; i < merged.length; i++) {
    const l = merged[i]
    if (!l.text.trim()) {
      const prev = withEnds[withEnds.length - 1]
      if (prev && prev.end === undefined) prev.end = l.start
      continue
    }
    withEnds.push(l)
  }
  return finalize(withEnds, meta, enhanced ? 'elrc' : 'lrc')
}

/** NetEase YRC: [startMs,durMs](wStartMs,wDurMs,0)text...   QRC: [startMs,durMs]text(wStartMs,wDurMs)... */
export function parseYRC(src: string): Lyrics {
  const raw: RawLine[] = []
  for (const lineRaw of src.split(/\r?\n/)) {
    const line = lineRaw.trim()
    const head = line.match(/^\[(\d+),(\d+)\]/)
    if (!head) continue
    const start = +head[1] / 1000
    const durMs = +head[2]
    const end = durMs > 0 ? start + durMs / 1000 : undefined
    const body = line.slice(head[0].length)
    const words: Word[] = []
    if (body.startsWith('(')) {
      const tag = /\((\d+),(\d+)(?:,\d+)?\)/g
      const marks: { startMs: number; durMs: number; idx: number; len: number }[] = []
      let m: RegExpExecArray | null
      while ((m = tag.exec(body))) marks.push({ startMs: +m[1], durMs: +m[2], idx: m.index, len: m[0].length })
      for (let i = 0; i < marks.length; i++) {
        const from = marks[i].idx + marks[i].len
        const to = i + 1 < marks.length ? marks[i + 1].idx : body.length
        const txt = body.slice(from, to)
        if (!txt) continue
        words.push({ text: txt, start: marks[i].startMs / 1000, end: (marks[i].startMs + marks[i].durMs) / 1000 })
      }
    } else {
      const qrc = /([^(]*)\((\d+),(\d+)\)/g
      let m: RegExpExecArray | null
      while ((m = qrc.exec(body))) if (m[1]) words.push({ text: m[1], start: +m[2] / 1000, end: (+m[2] + +m[3]) / 1000 })
    }
    const text = words.length ? words.map((w) => w.text).join('') : body
    const hasRealWordTiming = words.length > 1 || (words.length === 1 && words[0].end > words[0].start)
    raw.push({ start, end, text: text.trim(), words: hasRealWordTiming ? words : undefined })
  }
  return finalize(raw, {}, 'elrc')
}

/* ------------------------------------------------------------------ */
/* TTML (Apple Music style)                                           */
/* ------------------------------------------------------------------ */

export function parseTTML(src: string): Lyrics {
  const doc = new DOMParser().parseFromString(src, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error(t('lyrics.panel.ttmlParseError'))
  const meta: LyricMeta = {}
  const attr = (el: Element, qname: string) => {
    if (el.hasAttribute(qname)) return el.getAttribute(qname)
    const local = qname.includes(':') ? qname.split(':')[1] : qname
    for (const a of Array.from(el.attributes)) if (a.localName === local) return a.value
    return null
  }
  const roleOf = (el: Element) => attr(el, 'ttm:role') ?? el.getAttribute('role')
  // agents
  const agentMap = new Map<string, Agent>()
  let personIdx = 0
  for (const ag of Array.from(doc.getElementsByTagNameNS('*', 'agent'))) {
    const id = ag.getAttribute('xml:id') ?? attr(ag, 'id') ?? ''
    const type = ag.getAttribute('type')
    if (type === 'group' || type === 'other') agentMap.set(id, 'both')
    else agentMap.set(id, personIdx++ === 0 ? 'v1' : 'v2')
  }
  const titleEl = doc.getElementsByTagNameNS('*', 'title')[0]
  if (titleEl?.textContent) meta.title = titleEl.textContent.trim()

  // Apple-style translations in head
  const headTranslations = new Map<string, string>()
  for (const t of Array.from(doc.getElementsByTagNameNS('*', 'text'))) {
    const key = t.getAttribute('for')
    if (key && t.parentElement?.localName === 'translation') headTranslations.set(key, (t.textContent ?? '').trim())
  }

  const timing = doc.documentElement.getAttribute('itunes:timing') ?? attr(doc.documentElement, 'itunes:timing')

  const collectWords = (container: Element, lineStart: number, skipRoles = true): { text: string; words: Word[] } => {
    const words: Word[] = []
    let text = ''
    for (const node of Array.from(container.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) {
        const t = node.textContent ?? ''
        // whitespace between spans is meaningful (word separator)
        if (t && words.length) {
          const norm = t.replace(/\s+/g, ' ')
          words[words.length - 1].text += norm
          text += norm
        } else if (t.trim()) {
          words.push({ text: t, start: lineStart, end: lineStart + 0.3 })
          text += t
        }
        continue
      }
      if (node.nodeType !== Node.ELEMENT_NODE) continue
      const el = node as Element
      const role = roleOf(el)
      if (skipRoles && role) continue
      const b = el.getAttribute('begin')
      const e = el.getAttribute('end')
      if (b !== null && el.querySelector('span[begin]') === null) {
        const t = el.textContent ?? ''
        words.push({ text: t, start: parseClock(b), end: e ? parseClock(e) : parseClock(b) + 0.3 })
        text += t
      } else {
        const inner = collectWords(el, lineStart, skipRoles)
        words.push(...inner.words)
        text += inner.text
      }
    }
    return { text, words }
  }

  const raw: RawLine[] = []
  for (const p of Array.from(doc.getElementsByTagNameNS('*', 'p'))) {
    const b = p.getAttribute('begin')
    const e = p.getAttribute('end')
    if (b === null) continue
    const start = parseClock(b)
    const end = e ? parseClock(e) : undefined
    const agentId = attr(p, 'ttm:agent')
    const line: RawLine = { start, end, text: '', agent: agentId ? agentMap.get(agentId) : undefined }
    for (const el of Array.from(p.children)) {
      const role = roleOf(el)
      if (role === 'x-translation') line.translation = (el.textContent ?? '').trim()
      else if (role === 'x-roman') line.romanization = (el.textContent ?? '').trim()
      else if (role === 'x-bg') {
        const bg = collectWords(el, start)
        line.background = {
          text: bg.text.trim().replace(/^[(（]|[)）]$/g, ''),
          words: bg.words,
          start: el.getAttribute('begin') ? parseClock(el.getAttribute('begin')!) : undefined,
          end: el.getAttribute('end') ? parseClock(el.getAttribute('end')!) : undefined,
        }
      }
    }
    const main = collectWords(p, start)
    line.text = main.text.trim()
    const isWord = timing !== 'Line' && main.words.length > 1 && p.querySelector('span[begin]') !== null
    if (isWord) {
      line.words = main.words.filter((w) => w.text.length)
      // trim trailing space of the last word
      if (line.words.length) line.words[line.words.length - 1].text = line.words[line.words.length - 1].text.trimEnd()
    }
    const key = p.getAttribute('itunes:key') ?? attr(p, 'itunes:key')
    if (key && headTranslations.has(key) && !line.translation) line.translation = headTranslations.get(key)
    raw.push(line)
  }
  return finalize(raw, meta, 'ttml')
}

/* ------------------------------------------------------------------ */
/* SRT / WebVTT                                                       */
/* ------------------------------------------------------------------ */

export function parseSRT(src: string, isVtt = false): Lyrics {
  const blocks = src.replace(/\r/g, '').split(/\n{2,}/)
  const raw: RawLine[] = []
  const arrow = /((?:\d+:)?\d{1,2}:\d{1,2}[.,]\d{1,3})\s*-->\s*((?:\d+:)?\d{1,2}:\d{1,2}[.,]\d{1,3})/
  for (const block of blocks) {
    const ls = block.split('\n').filter((l) => l.trim() !== '')
    const idx = ls.findIndex((l) => arrow.test(l))
    if (idx < 0) continue
    const m = ls[idx].match(arrow)!
    const start = parseClock(m[1])
    const end = parseClock(m[2])
    const body = ls.slice(idx + 1)
    if (!body.length) continue
    const first = body[0]
    let words: Word[] | undefined
    // WebVTT karaoke timestamps: <00:00:01.500>
    if (isVtt && /<\d/.test(first)) {
      const marks = [...first.matchAll(/<((?:\d+:)?\d{1,2}:\d{1,2}\.\d{1,3})>/g)]
      const parts = first.split(/<(?:\d+:)?\d{1,2}:\d{1,2}\.\d{1,3}>/)
      words = []
      const times = [start, ...marks.map((x) => parseClock(x[1]))]
      parts.forEach((p, i) => {
        const t = p.replace(/<[^>]+>/g, '')
        if (!t) return
        words!.push({ text: t, start: times[i], end: times[i + 1] ?? end })
      })
    }
    const strip = (s: string) =>
      s
        .replace(/<[^>]+>/g, '')
        .replace(/\{[^}]+\}/g, '')
        .trim()
    raw.push({
      start,
      end,
      text: strip(first),
      words,
      translation: body[1] ? strip(body.slice(1).join(' ')) : undefined,
    })
  }
  return finalize(raw, {}, isVtt ? 'vtt' : 'srt')
}

/* ------------------------------------------------------------------ */
/* plain text (untimed)                                               */
/* ------------------------------------------------------------------ */

export function parsePlain(src: string, duration = 0): Lyrics {
  const ls = src
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
  const step = duration > 0 ? duration / (ls.length + 1) : 4
  return finalize(
    ls.map((text, i) => ({ start: step * (i + 0.5), end: step * (i + 1.4), text })),
    {},
    'text',
  )
}

/* ------------------------------------------------------------------ */

export function detectLyricFormat(name: string, src: string): LyricFormat | 'yrc' {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  const head = src.trimStart().slice(0, 400)
  if (ext === 'ttml' || ext === 'xml' || /^<\?xml|<tt[\s>]/.test(head)) return 'ttml'
  if (ext === 'vtt' || head.startsWith('WEBVTT')) return 'vtt'
  if (ext === 'srt' || /^\d+\s*\n\s*\d{1,2}:\d{2}:\d{2}[,.]\d+\s*-->/.test(head)) return 'srt'
  if (/^\[\d+,\d+\]/m.test(src)) return 'yrc'
  if (/\[\d{1,3}:\d{1,2}/.test(src)) return 'lrc'
  return 'text'
}

export function parseLyrics(name: string, src: string, duration = 0): Lyrics {
  const fmt = detectLyricFormat(name, src)
  switch (fmt) {
    case 'ttml':
      return parseTTML(src)
    case 'vtt':
      return parseSRT(src, true)
    case 'srt':
      return parseSRT(src)
    case 'yrc':
      return parseYRC(src)
    case 'lrc':
    case 'elrc':
      return parseLRC(src)
    default:
      return parsePlain(src, duration)
  }
}

/** Merge a separate translation lyric file into existing lyrics by nearest start time. */
export function mergeTranslation(base: Lyrics, trans: Lyrics): Lyrics {
  const lines = base.lines.map((l) => {
    let best: LyricLine | undefined
    let bd = 0.6
    for (const t of trans.lines) {
      const d = Math.abs(t.start - l.start)
      if (d < bd) {
        bd = d
        best = t
      }
    }
    return best ? { ...l, translation: best.text } : l
  })
  return { ...base, lines, hasTranslation: true }
}
