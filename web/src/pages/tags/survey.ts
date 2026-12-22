import type { FileTags, TagFile } from '../../api/client'
import { show } from './fields'

export type TagsOf = (f: TagFile) => FileTags

export interface Variant {
  value: string
  count: number
}

/** The values a tag has over some files, the most common first; '' where it is missing. */
export function variants(files: TagFile[], tagsOf: TagsOf, key: string): Variant[] {
  const n = new Map<string, number>()
  for (const f of files) {
    const v = show(tagsOf(f)[key])
    n.set(v, (n.get(v) ?? 0) + 1)
  }
  return [...n].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count)
}

/** What most of the files say, to tell the odd ones by. */
export function usual(files: TagFile[], tagsOf: TagsOf, key: string): string | undefined {
  const top = variants(files, tagsOf, key).find((v) => v.value)
  return top && top.count * 2 >= files.length ? top.value : undefined
}

/** The tags that hold an album together: where they differ, Navidrome splits it. */
export const ALBUM_KEYS = ['ALBUM', 'ALBUMARTIST'] as const

export type Issue =
  | { kind: 'mixed'; key: (typeof ALBUM_KEYS)[number]; count: number }
  | { kind: 'missing'; key: (typeof ALBUM_KEYS)[number]; paths: string[] }

/** What looks wrong with the folder as one album. A folder of loose songs is left alone. */
export function survey(files: TagFile[], tagsOf: TagsOf): Issue[] {
  const out: Issue[] = []
  for (const key of ALBUM_KEYS) {
    const named = variants(files, tagsOf, key).filter((v) => v.value)
    const lacking = files.filter((f) => !show(tagsOf(f)[key])).map((f) => f.path)
    if (named.length > 1 && named[0].count * 2 >= files.length) out.push({ kind: 'mixed', key, count: named.length })
    // an album artist nobody gave is common, and fine
    if (lacking.length && (key === 'ALBUM' || named.length)) out.push({ kind: 'missing', key, paths: lacking })
  }
  return out
}
