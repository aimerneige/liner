import { create } from 'zustand'
import { tagsApi, type FileTags, type TagChange, type TagFile, type TagSaveResult } from '../../api/client'
import { same, setTag, show, stem } from './fields'
import { guessFromName } from './pattern'

/**
 * What has been edited and not yet written: per file only the tags that
 * differ from it, [] for one to be removed. Kept outside the page, so that
 * edits survive going to another folder or page and are written together.
 */
export type Edits = Record<string, FileTags>

export const folderOf = (path: string) => path.split('/').slice(0, -1).join('/')

/** A file's tags with its edits. */
export function edited(f: TagFile, edits: FileTags | undefined): FileTags {
  if (!edits) return f.tags
  let out = f.tags
  for (const [k, v] of Object.entries(edits)) out = setTag(out, k, v)
  return out
}

/** Edits without those that say what the file says already. */
function prune(f: TagFile | undefined, e: FileTags): FileTags | undefined {
  if (!f) return e
  const kept = Object.entries(e).filter(([k, v]) => !same(f.tags[k], v))
  return kept.length ? Object.fromEntries(kept) : undefined
}

/** What a file without a title most likely is, from its name. */
export const guessOf = (f: TagFile) => (show(f.tags.TITLE) ? null : guessFromName(stem(f.name)))

/** The changes of several files, each only the tags it sets. */
export function withChanges(edits: Edits, files: Record<string, TagFile>, up: Record<string, FileTags>): Edits {
  const next = { ...edits }
  for (const [path, tags] of Object.entries(up)) {
    const f = files[path]
    let mine: FileTags = { ...next[path] }
    // a file without a title takes the track and title of its name as soon as anything of it is edited
    const guess = f && !next[path] ? guessOf(f) : null
    if (guess) for (const [k, v] of Object.entries(guess)) if (v && !show(f.tags[k])) mine[k] = [v]
    mine = { ...mine, ...tags }
    const kept = prune(f, mine)
    if (kept) next[path] = kept
    else delete next[path]
  }
  return next
}

/** how many steps back are kept */
const STEPS = 200

interface DraftState {
  /** the files read so far, by path */
  files: Record<string, TagFile>
  edits: Edits
  past: Edits[]
  future: Edits[]
  /** what the last edit was part of: typing in one field is one step */
  run: string | null
  saving: boolean
  /** files as just read from the folder; edits already in them are dropped */
  read: (files: TagFile[]) => void
  /** `run` joins the edit to the one before with the same run */
  edit: (up: Record<string, FileTags>, run?: string) => void
  /** back to what the files say: all, one file, or one of its tags */
  revert: (path?: string, key?: string) => void
  endRun: () => void
  undo: () => void
  redo: () => void
  save: () => Promise<TagSaveResult & { histories: string[] }>
}

export const useDrafts = create<DraftState>((set, get) => {
  const step = (edits: Edits, run: string | null = null) => {
    const s = get()
    if (run && run === s.run) return set({ edits, future: [] })
    set({ edits, run, past: [...s.past, s.edits].slice(-STEPS), future: [] })
  }
  return {
    files: {},
    edits: {},
    past: [],
    future: [],
    run: null,
    saving: false,
    read(list) {
      const s = get()
      const files = { ...s.files }
      const edits = { ...s.edits }
      for (const f of list) {
        files[f.path] = f
        if (!edits[f.path]) continue
        const kept = prune(f, edits[f.path])
        if (kept) edits[f.path] = kept
        else delete edits[f.path]
      }
      set({ files, edits })
    },
    edit(up, run) {
      const s = get()
      const next = withChanges(s.edits, s.files, up)
      if (Object.keys(up).every((p) => sameEdits(next[p], s.edits[p]))) return
      step(next, run)
    },
    revert(path, key) {
      const s = get()
      if (path === undefined) return step({})
      const next = { ...s.edits }
      const { [key ?? '']: _, ...rest } = next[path] ?? {}
      if (key !== undefined && Object.keys(rest).length) next[path] = rest
      else delete next[path]
      step(next)
    },
    endRun: () => get().run && set({ run: null }),
    undo() {
      const s = get()
      const last = s.past.at(-1)
      if (last) set({ edits: last, past: s.past.slice(0, -1), future: [s.edits, ...s.future], run: null })
    },
    redo() {
      const s = get()
      const [next, ...future] = s.future
      if (next) set({ edits: next, past: [...s.past, s.edits], future, run: null })
    },
    async save() {
      set({ saving: true })
      const all: TagSaveResult & { histories: string[] } = { files: [], errors: [], histories: [] }
      try {
        // one entry of the history for each folder
        for (const [folder, changes] of byFolder(get().edits)) {
          const r = await tagsApi.save(folder, changes)
          all.files.push(...r.files)
          all.errors.push(...r.errors)
          if (r.history) all.histories.push(r.history)
          all.historyError ??= r.historyError
          all.scan ||= r.scan
          const written = new Set(r.files.map((f) => f.path))
          set((s) => ({
            files: { ...s.files, ...Object.fromEntries(r.files.map((f) => [f.path, f])) },
            edits: Object.fromEntries(Object.entries(s.edits).filter(([p]) => !written.has(p))),
            // the steps before were taken from files that are no more
            past: [],
            future: [],
            run: null,
          }))
        }
      } finally {
        set({ saving: false })
      }
      return all
    },
  }
})

const sameEdits = (a: FileTags = {}, b: FileTags = {}) =>
  Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([k, v]) => k in b && same(v, b[k]))

/** The changes to write, folder by folder. */
export function byFolder(edits: Edits): [string, TagChange[]][] {
  const out = new Map<string, TagChange[]>()
  for (const [path, tags] of Object.entries(edits)) {
    const folder = folderOf(path)
    out.set(folder, [...(out.get(folder) ?? []), { path, tags }])
  }
  // read in the order of the names
  const at = new Intl.Collator(undefined, { numeric: true }).compare
  return [...out].map(([f, c]): [string, TagChange[]] => [f, c.sort((a, b) => at(a.path, b.path))]).sort((a, b) => at(a[0], b[0]))
}

export const countEdits = (edits: Edits) => Object.values(edits).reduce((n, t) => n + Object.keys(t).length, 0)

// a reload or closed tab would lose the edits
if (typeof window !== 'undefined')
  window.addEventListener('beforeunload', (e) => {
    if (Object.keys(useDrafts.getState().edits).length) e.preventDefault()
  })
