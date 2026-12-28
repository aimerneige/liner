/**
 * Albums kept in this browser to be played without a connection: their songs,
 * pictures and lyrics, and what the album's page shows. They are blobs in
 * IndexedDB, played from blob: URLs, so that neither the service worker nor a
 * cache has to answer requests for parts of a song.
 *
 * Each belongs to the account that downloaded it; other accounts of the same
 * browser do not see it. Logging out deletes one's own.
 */
import { create } from 'zustand'
import { api, ApiError, DISPLAY_COPY, sized, type AlbumDetail, type LyricsPayload, type Me, type Song } from '../api/client'
import { serverSource } from '../audio/quality'
import { dropLocalSong, setLocalSong } from '../audio/source'
import { t } from '../i18n'
import { useStore as useLumina } from '../lumina/core/store'
import { toast, useUI } from '../store/ui'
import { client } from './desktop'

export interface KeptAlbum {
  id: string
  user: string
  /** as the server told it, with the server's addresses of the pictures */
  detail: AlbumDetail
  lyrics: Record<string, LyricsPayload>
  /** the songs that are here */
  songs: string[]
  /** bytes, pictures included */
  size: number
  at: number
  /** everything has been fetched, also what turned out to be missing */
  complete: boolean
}

interface KeptFile {
  key: string
  album: string
  kind: 'song' | 'image'
  /** the song's id, or the picture's address in the album */
  ref: string
  /** the address a song came from, see audio/source.ts */
  from: string
  blob: Blob
}

interface State {
  /** of the account logged in, the latest first */
  albums: KeptAlbum[]
  /** the album being downloaded, and those after it */
  queue: { id: string; name: string }[]
  done: number
  total: number
  /** how much of the next song is here, 0 to 1 */
  part: number
}

export const useDownloads = create<State>(() => ({ albums: [], queue: [], done: 0, total: 0, part: 0 }))

/** Without the service worker, Liner would not open offline; the desktop client has its music at hand. */
export const canDownload = !client && window.isSecureContext && 'serviceWorker' in navigator && 'indexedDB' in window

const tracksOf = (d: AlbumDetail): Song[] => d.discs.flatMap((x) => x.tracks)

/* ---- the database -------------------------------------------------------- */

let opened: Promise<IDBDatabase> | undefined
function database() {
  return (opened ??= new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('liner-downloads', 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('albums', { keyPath: ['user', 'id'] })
      r.result.createObjectStore('files', { keyPath: 'key' }).createIndex('album', 'album')
    }
    r.onsuccess = () => {
      // another page wants a newer version, or the browser cleaned up
      r.result.onversionchange = () => r.result.close()
      r.result.onclose = () => (opened = undefined)
      resolve(r.result)
    }
    r.onerror = () => reject(r.error)
  }).catch((e) => {
    opened = undefined
    throw e
  }))
}

/** Runs one transaction; the answer comes once it is on the disk. */
async function transact<T>(mode: IDBTransactionMode, run: (albums: IDBObjectStore, files: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await database()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['albums', 'files'], mode)
    const r = run(tx.objectStore('albums'), tx.objectStore('files'))
    tx.oncomplete = () => resolve(r ? r.result : undefined)
    tx.onerror = tx.onabort = () => reject(tx.error ?? new DOMException('aborted', 'AbortError'))
  })
}

const owner = (user: string, id: string) => `${user}\n${id}`
const fileKey = (album: string, kind: KeptFile['kind'], ref: string) => `${album}\n${kind}\n${ref}`

/* ---- what is here ----------------------------------------------------------- */

/** pictures of downloaded albums: album and address on the server → blob: URL */
const pictures = new Map<string, Map<string, string>>()

let loadedFor: string | undefined
let loading: Promise<void> = Promise.resolve()

/** Reads what this account has downloaded, once. The files themselves stay on the disk. */
export function loadDownloads(user: string): Promise<void> {
  if (!canDownload || loadedFor === user) return loading
  forget()
  loadedFor = user
  return (loading = (async () => {
    try {
      const albums = ((await transact('readonly', (a) => a.getAll() as IDBRequest<KeptAlbum[]>)) ?? []).filter((a) => a.user === user)
      for (const a of albums) {
        const files = (await transact('readonly', (_, f) => f.index('album').getAll(owner(user, a.id)) as IDBRequest<KeptFile[]>)) ?? []
        if (loadedFor !== user) return
        files.forEach((f) => use(a.id, f))
        // the browser may have dropped some
        const there = new Set(files.filter((f) => f.kind === 'song').map((f) => f.ref))
        const songs = a.songs.filter((id) => there.has(id))
        if (songs.length < a.songs.length) Object.assign(a, { songs, complete: false })
      }
      useDownloads.setState({ albums: albums.sort((a, b) => b.at - a.at) })
    } catch (e) {
      loadedFor = undefined
      console.warn('[downloads]', e)
    }
  })())
}

function use(album: string, f: KeptFile) {
  if (f.kind === 'song') return setLocalSong(f.ref, f.blob, f.from)
  let of = pictures.get(album)
  if (!of) pictures.set(album, (of = new Map()))
  if (!of.has(f.ref)) of.set(f.ref, URL.createObjectURL(f.blob))
}

function forget(only?: string) {
  for (const a of useDownloads.getState().albums) {
    if (only && a.id !== only) continue
    a.songs.forEach(dropLocalSong)
    pictures.get(a.id)?.forEach((url) => URL.revokeObjectURL(url))
    pictures.delete(a.id)
  }
  useDownloads.setState((s) => ({ albums: only ? s.albums.filter((a) => a.id !== only) : [] }))
}

/** the server's address of a picture that is shown from here */
export function pictureFrom(url: string): string {
  for (const of of pictures.values()) for (const [from, here] of of) if (here === url) return from
  return url
}

const keptAlbum = (id: string) => useDownloads.getState().albums.find((a) => a.id === id)

/** every picture the album mentions, by its address without a size */
function picturesOf(d: AlbumDetail): string[] {
  const found = new Set<string>()
  JSON.stringify(d, (_, v) => {
    if (typeof v === 'string' && /^\/api\/(assets|cover)\/[^/]+$/.test(v)) found.add(v)
    return v
  })
  return [...found]
}

/** The album with the pictures that are here, and nothing to change on the server. */
export function localAlbum(k: KeptAlbum): AlbumDetail {
  const here = pictures.get(k.id)
  const d = JSON.parse(JSON.stringify(k.detail), (_, v) => (typeof v === 'string' ? (here?.get(v) ?? v) : v)) as AlbumDetail
  return { ...d, canEdit: false, canEditFiles: false }
}

/** The server gave no answer, or not one of its own. */
const noAnswer = (e: unknown) => (e instanceof ApiError ? e.status >= 502 : (e as Error).name !== 'AbortError')

async function orKept<T>(ask: () => Promise<T>, kept: () => T | undefined): Promise<T> {
  if (useUI.getState().offline) {
    const have = kept()
    if (have) return have
  }
  try {
    return await ask()
  } catch (e) {
    const have = noAnswer(e) ? kept() : undefined
    if (have) return have
    throw e
  }
}

/** An album from the server, or the downloaded one when it cannot be reached. */
export function albumOf(id: string): Promise<AlbumDetail> {
  return orKept(
    async () => {
      const d = await api.album(id)
      if (keptAlbum(id)) void renew(id, d)
      return d
    },
    () => {
      const k = keptAlbum(id)
      return k && localAlbum(k)
    },
  )
}

/** A song's lyrics, the same way. */
export function lyricsOf(songId: string, signal?: AbortSignal): Promise<LyricsPayload> {
  const album = () => useDownloads.getState().albums.find((a) => a.lyrics[songId])
  return orKept(
    async () => {
      const p = await api.lyrics(songId, signal)
      const k = album()
      if (k && JSON.stringify(k.lyrics[songId]) !== JSON.stringify(p)) void save({ ...k, lyrics: { ...k.lyrics, [songId]: p } }).catch(() => {})
      return p
    },
    () => album()?.lyrics[songId],
  )
}

/* ---- downloading ------------------------------------------------------------ */

async function save(k: KeptAlbum) {
  await transact('readwrite', (a) => void a.put(k))
  if (loadedFor !== k.user) return
  useDownloads.setState((s) => ({ albums: s.albums.some((a) => a.id === k.id) ? s.albums.map((a) => (a.id === k.id ? k : a)) : [k, ...s.albums] }))
}

let running: AbortController | undefined
/** the album being downloaded, until it is done or stopped */
let current: Promise<void> = Promise.resolve()

export function download(d: Pick<AlbumDetail, 'id' | 'name'>) {
  const { queue } = useDownloads.getState()
  if (queue.some((x) => x.id === d.id)) return
  useDownloads.setState({ queue: [...queue, { id: d.id, name: d.name }] })
  if (!queue.length) void work()
}

/** Stops; what is here already stays, to go on from. */
export function stopDownload(id: string) {
  const { queue } = useDownloads.getState()
  if (queue[0]?.id === id) running?.abort()
  else useDownloads.setState({ queue: queue.filter((x) => x.id !== id) })
}

async function work() {
  // asks the browser not to clear them when it is short of space
  void navigator.storage?.persist?.().catch(() => {})
  for (;;) {
    const next = useDownloads.getState().queue[0]
    if (!next) return
    running = new AbortController()
    useDownloads.setState({ done: 0, total: 0, part: 0 })
    try {
      const album = fetchAlbum(next.id, running.signal)
      current = album.catch(() => {})
      await album
    } catch (e) {
      if (!running.signal.aborted) {
        const full = (e as Error).name === 'QuotaExceededError'
        toast(full ? t('library.downloads.full') : t('library.downloads.failed', { name: next.name, error: (e as Error).message }), 'error')
      }
    }
    useDownloads.setState((s) => ({ queue: s.queue.slice(1) }))
  }
}

/** The body of an answer, telling now and then how many bytes are here. */
async function read(res: Response, onBytes: (n: number) => void): Promise<Blob> {
  if (!res.body) return res.blob()
  const reader = res.body.getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let n = 0
  let told = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) return new Blob(chunks, { type: res.headers.get('Content-Type') ?? '' })
    chunks.push(value)
    n += value.length
    if (Date.now() - told < 200) continue
    told = Date.now()
    onBytes(n)
  }
}

async function get(url: string, signal: AbortSignal, onPart?: (part: number) => void): Promise<Blob> {
  const res = await fetch(url, { credentials: 'same-origin', signal })
  if (!res.ok || res.redirected) throw new ApiError(res.status, `HTTP ${res.status}`)
  const size = Number(res.headers.get('Content-Length'))
  const blob = onPart && size ? await read(res, (n) => onPart(Math.min(1, n / size))) : await res.blob()
  if (!blob.size || (size && !res.headers.get('Content-Encoding') && blob.size !== size)) throw new Error(t('common.offline.title'))
  return blob
}

async function fetchAlbum(id: string, signal: AbortSignal) {
  const user = useUI.getState().me?.username
  if (!user) return
  await loadDownloads(user)
  const detail = await api.album(id)
  const tracks = tracksOf(detail)
  const had = keptAlbum(id)
  let k: KeptAlbum = { id, user, lyrics: {}, songs: [], size: 0, at: Date.now(), ...had, detail, complete: false }
  const progress = () => useDownloads.setState({ done: k.songs.filter((s) => tracks.some((x) => x.id === s)).length, total: tracks.length, part: 0 })
  const keep = async (kind: KeptFile['kind'], ref: string, from: string) => {
    const blob = await get(from, signal, kind === 'song' ? (part) => useDownloads.setState({ part }) : undefined)
    signal.throwIfAborted()
    const f: KeptFile = { key: fileKey(owner(user, id), kind, ref), album: owner(user, id), kind, ref, from, blob }
    // another account logged in, or the album was deleted meanwhile
    if (loadedFor !== user) throw new DOMException('stopped', 'AbortError')
    await transact('readwrite', (_, files) => void files.put(f))
    use(id, f)
    k = { ...k, size: k.size + blob.size, songs: kind === 'song' ? [...k.songs, ref] : k.songs }
  }
  await save(k)
  progress()

  // pictures and lyrics first: they are small, and wanted with the first song
  const have = pictures.get(id)
  for (const url of picturesOf(detail)) {
    if (have?.has(url)) continue
    try {
      await keep('image', url, sized(url, DISPLAY_COPY)!)
    } catch (e) {
      if (!(e instanceof ApiError)) throw e // this one is broken on the server too
    }
  }
  const quality = useLumina.getState().settings.downloadQuality
  for (const s of tracks) {
    signal.throwIfAborted()
    if (!k.lyrics[s.id]) k = { ...k, lyrics: { ...k.lyrics, [s.id]: await api.lyrics(s.id, signal) } }
    if (!k.songs.includes(s.id)) await keep('song', s.id, serverSource(s, quality))
    await save(k)
    progress()
  }
  await save({ ...k, complete: true })
}

/** The album was changed on the server: what is shown of it follows, its songs stay. */
async function renew(id: string, detail: AlbumDetail) {
  const k = keptAlbum(id)
  if (!k || useDownloads.getState().queue.some((x) => x.id === id) || JSON.stringify(k.detail) === JSON.stringify(detail)) return
  const complete = k.complete && tracksOf(detail).every((s) => k.songs.includes(s.id)) && picturesOf(detail).every((p) => pictures.get(id)?.has(p) || picturesOf(k.detail).includes(p))
  await save({ ...k, detail, complete }).catch((e) => console.warn('[downloads]', e))
}

/** Deletes an album from this browser, or all of this account's. */
export async function removeDownload(id?: string) {
  const user = loadedFor
  if (!user) return
  const ids = id ? [id] : useDownloads.getState().albums.map((a) => a.id)
  const busy = useDownloads.getState().queue[0]?.id
  if (id) stopDownload(id)
  else {
    useDownloads.setState((s) => ({ queue: s.queue.slice(0, 1) }))
    running?.abort()
  }
  // it must not save anything after that
  if (busy && (!id || id === busy)) await current
  for (const x of ids) {
    const range = IDBKeyRange.only(owner(user, x))
    await transact('readwrite', (albums, files) => {
      albums.delete([user, x])
      files.index('album').openKeyCursor(range).onsuccess = (e) => {
        const at = (e.target as IDBRequest<IDBCursor | null>).result
        if (!at) return
        files.delete(at.primaryKey)
        at.continue()
      }
    })
    forget(x)
  }
}

/* ---- without a connection -------------------------------------------------- */

const ME = 'liner.me'

/** Remembers who is logged in, to open the downloads without asking the server. */
export const rememberMe = (me: Me | null) => (me ? localStorage.setItem(ME, JSON.stringify(me)) : localStorage.removeItem(ME))

/** The account to go on with offline; nobody when there is nothing to play. */
export async function offlineMe(): Promise<Me | undefined> {
  if (!canDownload) return
  try {
    const me = JSON.parse(localStorage.getItem(ME) ?? 'null') as Me | null
    if (!me?.username) return
    await loadDownloads(me.username)
    if (useDownloads.getState().albums.some((a) => a.songs.length)) return { ...me, isAdmin: false, canEdit: false }
  } catch {
    /* no storage */
  }
}
