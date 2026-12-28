import type { AskedTag, IncomingMatch } from '../api/client'

/** Which file each track gets, by track; a file is there once at most. */
export type Assigned = Record<string, string>

export const assignedBy = (m: IncomingMatch): Assigned => Object.fromEntries(m.files.filter((f) => f.track).map((f) => [f.track, f.path]))

/** Gives a track another file ('' for none), taking it from the track that had it. */
export function assign(now: Assigned, track: string, path: string): Assigned {
  const out = Object.fromEntries(Object.entries(now).filter(([t, p]) => t !== track && p !== path))
  if (path) out[track] = path
  return out
}

/** a tag that files have with another value than MusicBrainz */
export interface TagConflict {
  id: string
  tag: AskedTag
  have: string
  want: string
  paths: string[]
}

const ORDER: AskedTag[] = ['ALBUM', 'ALBUMARTIST', 'ORIGINALDATE', 'DATE', 'TITLE', 'ARTIST']

/** a date that only says more or less than the other is no other date */
const same = (tag: AskedTag, have: string, want: string) =>
  have === want || ((tag === 'DATE' || tag === 'ORIGINALDATE') && (have.startsWith(want) || want.startsWith(have)))

/** The conflicts of the chosen files, equal ones together. As the server decides it (incomingChanges in incoming.go). */
export function tagConflicts(m: IncomingMatch, assigned: Assigned): TagConflict[] {
  const files = new Map(m.files.map((f) => [f.path, f]))
  const out = new Map<string, TagConflict>()
  for (const tag of ORDER) {
    for (const [track, want] of Object.entries(m.tracks)) {
      const path = assigned[track]
      const have = files.get(path)?.tags[tag]
      const wanted = want[tag]
      if (!have || !wanted || same(tag, have, wanted)) continue
      const id = JSON.stringify([tag, have, wanted])
      const c = out.get(id) ?? { id, tag, have, want: wanted, paths: [] }
      c.paths.push(path)
      out.set(id, c)
    }
  }
  return [...out.values()]
}

/** What to take from MusicBrainz, by file, given the ids of the conflicts ticked. */
export function replaced(conflicts: TagConflict[], ticked: ReadonlySet<string>): Record<string, AskedTag[]> {
  const out: Record<string, AskedTag[]> = {}
  for (const c of conflicts) if (ticked.has(c.id)) for (const p of c.paths) (out[p] ??= []).push(c.tag)
  return out
}
