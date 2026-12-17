import type { FileTags, TagChange, TagFile } from '../../api/client'
import type { TranslateFn } from '../../i18n'

/** Tags with a translated name; others show their own key. */
export const NAMED = [
  'TRACKNUMBER',
  'DISCNUMBER',
  'TITLE',
  'ARTIST',
  'ALBUM',
  'ALBUMARTIST',
  'DATE',
  'GENRE',
  'COMPILATION',
  'COMMENT',
  'COMPOSER',
  'LYRICIST',
  'LYRICS',
  'DISCSUBTITLE',
  'TRACKTOTAL',
  'DISCTOTAL',
  'LABEL',
  'CATALOGNUMBER',
  'BARCODE',
  'ISRC',
] as const
type Named = (typeof NAMED)[number]

/** The columns of the editor table, in order. */
export const COLUMNS: readonly { key: Named; width: number }[] = [
  { key: 'TRACKNUMBER', width: 64 },
  { key: 'DISCNUMBER', width: 56 },
  { key: 'TITLE', width: 220 },
  { key: 'ARTIST', width: 180 },
  { key: 'ALBUM', width: 200 },
  { key: 'ALBUMARTIST', width: 160 },
  { key: 'DATE', width: 80 },
  { key: 'GENRE', width: 110 },
]

export const isNamed = (key: string): key is Named => (NAMED as readonly string[]).includes(key)

/** The tag's name in the interface language, else its key. */
export const fieldName = (t: TranslateFn, key: string) => (isNamed(key) ? t(`tags.fields.${key}`) : key)

/** Text shown in a cell: multiple values joined with "; ". */
export const show = (v: string[] | undefined) => (v ?? []).join('; ')

/** Parse a cell back into values. */
export const parse = (s: string): string[] =>
  s
    .split(/\s*;\s*/)
    .map((x) => x.trim())
    .filter(Boolean)

export const same = (a: string[] | undefined, b: string[] | undefined) => show(a) === show(b)

/** The changes needed to turn each file's tags into its draft. */
export function diff(files: TagFile[], drafts: Record<string, FileTags>): TagChange[] {
  const out: TagChange[] = []
  for (const f of files) {
    const d = drafts[f.path]
    if (!d) continue
    const tags: FileTags = {}
    for (const k of new Set([...Object.keys(f.tags), ...Object.keys(d)])) {
      if (!same(f.tags[k], d[k])) tags[k] = d[k] ?? []
    }
    if (Object.keys(tags).length) out.push({ path: f.path, tags })
  }
  return out
}

/** Set one tag in a draft ([] removes it). */
export function setTag(t: FileTags, key: string, values: string[]): FileTags {
  const next = { ...t }
  if (values.length) next[key] = values
  else delete next[key]
  return next
}

export function fmtSize(b: number) {
  return b > 1 << 20 ? `${(b / (1 << 20)).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`
}

/** File name without extension. */
export const stem = (name: string) => name.replace(/\.[^.]+$/, '')

/** Encoding ids from the server, and their names' keys. */
export const ENCODING_KEYS = {
  utf8: 'utf8',
  shift_jis: 'shiftJis',
  'euc-jp': 'eucJp',
  cp949: 'cp949',
  gbk: 'gbk',
  big5: 'big5',
  cp1251: 'cp1251',
} as const

export const encodingName = (t: TranslateFn, id: string) =>
  id in ENCODING_KEYS ? t(`tags.encoding.names.${ENCODING_KEYS[id as keyof typeof ENCODING_KEYS]}`) : id
