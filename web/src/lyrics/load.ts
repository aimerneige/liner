import type { LyricTranslation, LyricsPayload } from '../api/client'
import { parseLyrics } from './parsers'
import type { LyricLine, Lyrics } from './types'

const EXT: Record<string, string> = { ttml: 'ttml', vtt: 'vtt', srt: 'srt', text: 'txt', yrc: 'lrc', lrc: 'lrc', elrc: 'lrc' }

export function lineTag(start: number) {
  const ms = Math.round(start * 1000)
  const min = String(Math.floor(ms / 60000)).padStart(2, '0')
  const sec = String(Math.floor(ms / 1000) % 60).padStart(2, '0')
  return `[${min}:${sec}.${String(ms % 1000).padStart(3, '0')}]`
}

/**
 * A translation saved line for line (AI results, the line editor) has exactly
 * one row per vocal line, at that line's time; a row may be empty. Matching by
 * position preserves simultaneous voices and works even if a plain lyric's
 * estimated timing changes. Anything else is matched by time.
 */
function mergeTranslation(base: Lyrics, src: string): Lyrics {
  const rows = src.split(/\r?\n/)
  if (rows.length !== base.lines.length || !rows.every((row, i) =>
    base.format === 'text' ? /^\[\d+:\d+\.\d+\]/.test(row) : row.startsWith(lineTag(base.lines[i].start)),
  )) return mergeSecondary(base, src, 'translation')
  const lines = base.lines.map((l, i) => ({ ...l, translation: l.translation || rows[i].slice(rows[i].indexOf(']') + 1).trim() || undefined }))
  return { ...base, lines, hasTranslation: lines.some((l) => l.translation) }
}

/** Attach a secondary line-synced lyric (translation / romaji) by nearest start time. */
export function mergeSecondary(base: Lyrics, src: string, field: 'translation' | 'romanization'): Lyrics {
  let extra: Lyrics
  try {
    extra = parseLyrics('x.lrc', src)
  } catch {
    return base
  }
  const pool = extra.lines.filter((l) => l.text.trim())
  if (!pool.length) return base
  let j = 0
  const lines: LyricLine[] = base.lines.map((l) => {
    while (j < pool.length - 1 && Math.abs(pool[j + 1].start - l.start) <= Math.abs(pool[j].start - l.start)) j++
    const best = pool[j]
    if (best && Math.abs(best.start - l.start) < 0.6 && !l[field]) return { ...l, [field]: best.text }
    return l
  })
  return { ...base, lines, hasTranslation: base.hasTranslation || field === 'translation' }
}

/**
 * The lyric to show, with `translation` (one of p.translations) on its lines.
 * A saved translation takes the place of any the lyric file carries itself.
 */
export function buildLyrics(p: LyricsPayload | undefined, duration = 0, translation?: LyricTranslation): Lyrics | undefined {
  if (!p?.found || !p.content?.trim()) return undefined
  let ly: Lyrics
  try {
    ly = parseLyrics('lyric.' + (EXT[p.format ?? ''] ?? 'lrc'), p.content, duration)
  } catch (e) {
    console.warn('[lyrics] parse failed', e)
    return undefined
  }
  if (translation?.content.trim()) {
    ly = { ...ly, lines: ly.lines.map((l) => ({ ...l, translation: undefined })), hasTranslation: false }
    ly = mergeTranslation(ly, translation.content)
  }
  if (p.romaji) ly = mergeSecondary(ly, p.romaji, 'romanization')
  return ly.lines.length ? ly : undefined
}

/**
 * Tap sync: the line starting nearest to lyric time `now` (within 4 s) and the
 * change of offset (ms) that makes it start exactly now. Lyric time is media
 * time + offset, so a line that is still ahead needs a larger offset.
 */
export function tapSync(lines: Pick<LyricLine, 'start'>[], now: number) {
  let index = -1
  let dist = 4
  lines.forEach((l, i) => {
    const d = Math.abs(l.start - now)
    if (d < dist) {
      dist = d
      index = i
    }
  })
  return index < 0 ? undefined : { index, deltaMs: Math.round((lines[index].start - now) * 1000) }
}

/** Lyric-time offset in seconds: stored offset + the file's own [offset:] tag. */
export function lyricOffset(p: LyricsPayload | undefined, ly: Lyrics | undefined) {
  return (p?.offsetMs ?? 0) / 1000 + (ly?.meta.offset ?? 0)
}
