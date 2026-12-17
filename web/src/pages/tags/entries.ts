import type { TagFile, FileTags } from '../../api/client'

/** One tag value of one file, flattened for the encoding analysis. */
export interface Entry {
  path: string
  key: string
  index: number
  text: string
}

export function entries(files: TagFile[], tagsOf: (f: TagFile) => FileTags): Entry[] {
  const out: Entry[] = []
  for (const f of files) {
    for (const [key, vals] of Object.entries(tagsOf(f))) vals.forEach((text, index) => out.push({ path: f.path, key, index, text }))
  }
  return out
}

/** Apply decoded texts back onto per-file tag updates (only changed keys). */
export function updatesFrom(es: Entry[], decoded: string[], keys: Set<string>, tagsOf: (path: string) => FileTags) {
  const up: Record<string, FileTags> = {}
  es.forEach((e, i) => {
    if (!keys.has(e.key) || decoded[i] === e.text) return
    const cur = (up[e.path] ??= {})
    const vals = (cur[e.key] ??= [...(tagsOf(e.path)[e.key] ?? [])])
    vals[e.index] = decoded[i]
  })
  return up
}
