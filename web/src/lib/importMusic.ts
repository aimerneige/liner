import { create } from 'zustand'

/** a file to import, with its path below what was dropped or picked */
export interface Picked {
  path: string
  file: File
}

/** What comes with music, as the server knows it (server/internal/api/import.go); the rest is not even sent. */
const TAKEN = new Set(
  (
    'flac mp3 m4a m4b mp4 aac ogg oga opus spx wav aif aiff aifc wma wv ape mpc tta dsf ' +
    'lrc txt cue log m3u m3u8 jpg jpeg png webp gif pdf srt vtt ttml zip'
  ).split(' '),
)
const ARCHIVES = new Set(['rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz'])

const name = (path: string) => path.slice(path.lastIndexOf('/') + 1)

export interface Sorted {
  take: Picked[]
  /** archives of kinds that cannot be opened */
  archives: string[]
  ignored: number
}

export function sortPicked(files: Picked[]): Sorted {
  const out: Sorted = { take: [], archives: [], ignored: 0 }
  for (const f of files) {
    const parts = f.path.split('/')
    // .DS_Store and the like are nobody's files
    if (parts.some((p) => p.startsWith('.') || p === '__MACOSX')) continue
    const ext = name(f.path).split('.').pop()!.toLowerCase()
    if (TAKEN.has(ext) || name(f.path).toLowerCase() === 'liner.json') out.take.push(f)
    else if (ARCHIVES.has(ext)) out.archives.push(name(f.path))
    else out.ignored++
  }
  return out
}

const all = async (dir: FileSystemDirectoryEntry) => {
  const reader = dir.createReader()
  const out: FileSystemEntry[] = []
  // it hands them out in portions, and an empty one at the end
  for (;;) {
    const some = await new Promise<FileSystemEntry[]>((ok, no) => reader.readEntries(ok, no))
    if (!some.length) return out
    out.push(...some)
  }
}

async function walk(entry: FileSystemEntry, into: Picked[]) {
  const path = entry.fullPath.replace(/^\//, '')
  if (entry.isFile) into.push({ path, file: await new Promise<File>((ok, no) => (entry as FileSystemFileEntry).file(ok, no)) })
  else for (const e of await all(entry as FileSystemDirectoryEntry)) await walk(e, into)
}

/** The files dropped, those in folders included. To be called right in the event: the entries are gone after it. */
export function dropped(data: DataTransfer): Promise<Picked[]> {
  const items = [...data.items].filter((i) => i.kind === 'file').map((i) => i.webkitGetAsEntry() ?? i.getAsFile())
  return (async () => {
    const out: Picked[] = []
    for (const i of items) {
      if (i instanceof File) out.push({ path: i.name, file: i })
      else if (i) await walk(i, out)
    }
    return out
  })()
}

export const chosen = (list: FileList): Picked[] => [...list].map((file) => ({ path: file.webkitRelativePath || file.name, file }))

interface ImportState {
  /** an administrator, and the music folder can be written to */
  can: boolean
  open: boolean
  /** goes up when albums came in, for the library to look out for them */
  came: number
}

export const useImport = create<ImportState>(() => ({ can: false, open: false, came: 0 }))
export const openImport = () => useImport.setState({ open: true })
