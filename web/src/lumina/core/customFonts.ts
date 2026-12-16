/**
 * Fonts beyond the built-in list:
 *
 * - srv:<family>: files in the server's font folder (LINER_FONT_DIR), for
 *   fonts the administrator may share with Liner's users but not publish,
 *   such as commercial ones. A face is fetched the first time a lyric needs
 *   it, with its progress in useCustomFonts, and then kept in this browser's
 *   IndexedDB.
 * - local:<family>: files the listener picked on this device. They never
 *   leave the browser; IndexedDB holds them.
 *
 * Every face of a family registers with document.fonts under a generated
 * name, so the font never collides with an installed one of the same name.
 */
import { create } from 'zustand'
import { api, fontUrl, type ServerFontFace } from '../../api/client'
import { guessFontMeta, readFontMeta, type FontMeta } from './fontMeta'
import { isFontLang, type FontLang } from './fontLang'

export type CustomFontId = `srv:${string}` | `local:${string}`

export function isCustomFont(font: string): font is CustomFontId {
  return font.startsWith('srv:') || font.startsWith('local:')
}

export interface CustomFace extends FontMeta {
  id: string
  format: string
  size: number
}

interface LocalFace extends CustomFace {
  fileName: string
  added: number
  data: Blob
}

export interface CustomFamily {
  key: CustomFontId
  family: string
  localFamily?: string
  /** what most of its faces are made for */
  lang: FontLang
  faces: CustomFace[]
  /** bytes, all faces together */
  size: number
}

export type LoadStatus = 'loading' | 'ready' | 'error'

/** bytes of a family's faces on their way from the server */
export interface Download {
  loaded: number
  total: number
}

interface State {
  /** null until listed; the server folder is empty or missing when [] */
  server: CustomFamily[] | null
  local: CustomFamily[] | null
  /** server faces kept in this browser, by face id */
  cached: Record<string, true>
  status: Record<string, LoadStatus>
  /** server families downloading now, by key */
  downloads: Record<string, Download>
}

export const useCustomFonts = create<State>()(() => ({ server: null, local: null, cached: {}, status: {}, downloads: {} }))

const setStatus = (key: string, s: LoadStatus) =>
  useCustomFonts.setState((st) => (st.status[key] === s ? st : { status: { ...st.status, [key]: s } }))

/* ---------------- IndexedDB ---------------- */

const DB_NAME = 'liner-fonts'
type StoreName = 'local' | 'server'
let dbPromise: Promise<IDBDatabase> | null = null

function db(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('IndexedDB is not available'))
  dbPromise ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('local', { keyPath: 'id' })
      req.result.createObjectStore('server', { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }).catch((e) => {
    dbPromise = null
    throw e
  })
  return dbPromise
}

async function tx<T>(store: StoreName, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const d = await db()
  return new Promise<T>((resolve, reject) => {
    const t = d.transaction(store, mode)
    const req = run(t.objectStore(store))
    t.oncomplete = () => resolve(req ? req.result : (undefined as T))
    t.onerror = () => reject(t.error)
    t.onabort = () => reject(t.error)
  })
}

const idbAll = <T>(store: StoreName) => tx<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>)
const idbKeys = (store: StoreName) => tx<IDBValidKey[]>(store, 'readonly', (s) => s.getAllKeys())
const idbGet = <T>(store: StoreName, id: string) => tx<T | undefined>(store, 'readonly', (s) => s.get(id) as IDBRequest<T | undefined>)
const idbPut = (store: StoreName, v: unknown) => tx(store, 'readwrite', (s) => void s.put(v))
const idbDelete = (store: StoreName, ids: string[]) => tx(store, 'readwrite', (s) => ids.forEach((id) => s.delete(id)))

/** ask the browser not to evict the fonts when storage runs low */
function persistStorage() {
  void navigator.storage?.persist?.().catch(() => {})
}

/* ---------------- lists ---------------- */

function group(prefix: 'srv' | 'local', faces: CustomFace[]): CustomFamily[] {
  const by = new Map<string, CustomFamily>()
  for (const f of faces) {
    const key = `${prefix}:${f.family}` as CustomFontId
    let fam = by.get(key)
    if (!fam) by.set(key, (fam = { key, family: f.family, lang: f.lang, faces: [], size: 0 }))
    fam.localFamily ??= f.localFamily
    fam.faces.push(f)
    fam.size += f.size
  }
  const out = [...by.values()]
  for (const fam of out) {
    fam.faces.sort((a, b) => a.weight - b.weight || Number(a.italic) - Number(b.italic))
    fam.lang = majorityLang(fam.faces)
  }
  return out.sort((a, b) => a.family.localeCompare(b.family))
}

function majorityLang(faces: CustomFace[]): FontLang {
  const count = new Map<FontLang, number>()
  for (const f of faces) count.set(f.lang, (count.get(f.lang) ?? 0) + 1)
  let best: FontLang = faces[0]?.lang ?? 'other'
  for (const [l, n] of count) if (n > (count.get(best) ?? 0)) best = l
  return best
}

let serverList: Promise<void> | null = null

/** list the server's fonts again; forgets kept files that are gone from it */
export function refreshServerFonts(): Promise<void> {
  serverList ??= (async () => {
    try {
      const faces = await api.fonts()
      const families = group(
        'srv',
        faces.map(({ id, family, localFamily, weight, weightMax, italic, lang, format, size }: ServerFontFace) => ({
          id,
          family,
          localFamily,
          weight,
          weightMax,
          italic,
          lang: isFontLang(lang) ? lang : 'other',
          format,
          size,
        })),
      )
      const ids = new Set(faces.map((f) => f.id))
      let cached: Record<string, true> = {}
      try {
        const kept = (await idbKeys('server')).map(String)
        const gone = kept.filter((id) => !ids.has(id))
        if (gone.length) await idbDelete('server', gone)
        cached = Object.fromEntries(kept.filter((id) => ids.has(id)).map((id) => [id, true as const]))
      } catch {
        /* no IndexedDB: the HTTP cache still keeps the files */
      }
      useCustomFonts.setState({ server: families, cached })
    } catch {
      useCustomFonts.setState((s) => ({ server: s.server ?? [] }))
    } finally {
      serverList = null
    }
  })()
  return serverList
}

let localFaces: LocalFace[] = []

export async function refreshLocalFonts(): Promise<void> {
  try {
    localFaces = await idbAll<LocalFace>('local')
  } catch {
    localFaces = []
  }
  // faces kept before fonts were filed by language
  for (const f of localFaces) {
    if (isFontLang(f.lang)) continue
    f.lang = ((await readFontMeta(await f.data.arrayBuffer()).catch(() => null)) ?? guessFontMeta(f.fileName)).lang
    await idbPut('local', f).catch(() => {})
  }
  useCustomFonts.setState({ local: group('local', localFaces) })
}

async function family(key: CustomFontId): Promise<CustomFamily | undefined> {
  const local = key.startsWith('local:')
  let list = local ? useCustomFonts.getState().local : useCustomFonts.getState().server
  if (!list) {
    await (local ? refreshLocalFonts() : refreshServerFonts())
    list = local ? useCustomFonts.getState().local : useCustomFonts.getState().server
  }
  return list?.find((f) => f.key === key)
}

/* ---------------- loading ---------------- */

/** FNV-1a: a short, stable CSS name for a family */
export function cssFamily(key: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193)
  return 'liner-font-' + (h >>> 0).toString(36)
}

const started = new Map<string, Promise<void>>()
const registered = new Map<string, FontFace[]>()

/** canvas styles redraw on this event once a face is in */
function announce() {
  document.fonts.dispatchEvent(new Event('loadingdone'))
}

function descriptors(f: CustomFace): FontFaceDescriptors {
  return {
    weight: f.weightMax ? `${f.weight} ${f.weightMax}` : String(f.weight),
    style: f.italic ? 'italic' : 'normal',
    display: 'swap',
  }
}

/* ---------------- server downloads ---------------- */

/**
 * Stands in for a server face that is not in this browser yet: a font with
 * no glyphs, so text falls through to the next font of the stack. The
 * browser loads it only when some text needs that face, and that is the cue
 * to download the real one, which then takes its place.
 */
const BLANK_FONT = 'data:font/woff2;base64,d09GMgABAAAAAAEUAAoAAAAAAmwAAADMAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAABmAANAocNgE2AiQDCAsGAAQgBVoHJhvLAWAeB87pLVYRNzxqQsSVDv8i/muq++7+je20hkVQSoVBpDIoAKBYMtzBslvKNlsmw2hYpE4UGb4+eUtBdXJ84EMgEljLKOWQAs3iFlBuY1OP4NJeO/qqZ5/ZUChn4E2NxaJvAg0dV7rgSplQSlisqw5PEQANFILCABQIdTiO64MAgvBzj/30+X/b+x/8vteYAcrcoGsg9Gm9J3uAzAIAaCMSO5oS0AAAUG4FxEBAszF0qZ04cBSiOXFzeef/ogrUCmeYVH6ReJhtyQAA'

/** bytes so far of each face downloading, by family */
const inFlight = new Map<string, Map<string, Download>>()
let progressTimer: ReturnType<typeof setTimeout> | null = null

function publishDownloads() {
  progressTimer = null
  const downloads: Record<string, Download> = {}
  for (const [key, faces] of inFlight) {
    const d = { loaded: 0, total: 0 }
    for (const f of faces.values()) {
      d.loaded += f.loaded
      d.total += Math.max(f.total, f.loaded)
    }
    downloads[key] = d
  }
  useCustomFonts.setState({ downloads })
}

/** at most a few renders a second while bytes come in */
function noteProgress(key: string, id: string, d: Download | null) {
  let faces = inFlight.get(key)
  if (d) {
    if (!faces) inFlight.set(key, (faces = new Map()))
    faces.set(id, d)
  } else if (faces) {
    faces.delete(id)
    if (!faces.size) inFlight.delete(key)
  }
  if (!d || d.loaded === 0) {
    if (progressTimer) clearTimeout(progressTimer)
    publishDownloads()
  } else progressTimer ??= setTimeout(publishDownloads, 150)
}

async function download(id: string, size: number, onBytes: (loaded: number, total: number) => void): Promise<Blob> {
  const res = await fetch(fontUrl(id), { credentials: 'same-origin' })
  if (!res.ok) throw new Error(`font download: HTTP ${res.status}`)
  const total = Number(res.headers.get('Content-Length')) || size
  if (!res.body) return res.blob()
  const reader = res.body.getReader()
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let loaded = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    loaded += value.byteLength
    onBytes(loaded, total)
  }
  return new Blob(chunks, { type: res.headers.get('Content-Type') ?? '' })
}

const fetching = new Map<string, Promise<void>>()

/** download a server face with its progress, keep it, and put it in place of its stand-in */
function fetchServerFace(key: CustomFontId, f: CustomFace, standIn: FontFace) {
  if (fetching.has(f.id)) return
  const p = (async () => {
    noteProgress(key, f.id, { loaded: 0, total: f.size })
    try {
      const data = await download(f.id, f.size, (loaded, total) => noteProgress(key, f.id, { loaded, total }))
      const face = new FontFace(cssFamily(key), await data.arrayBuffer(), descriptors(f))
      await face.load()
      const faces = registered.get(key)
      const at = faces?.indexOf(standIn) ?? -1
      if (!faces || at < 0) return // the family went away meanwhile
      document.fonts.add(face)
      document.fonts.delete(standIn)
      faces[at] = face
      announce()
      try {
        await idbPut('server', { id: f.id, data })
        persistStorage()
        useCustomFonts.setState((s) => ({ cached: { ...s.cached, [f.id]: true } }))
      } catch {
        /* used now, downloaded again next time */
      }
    } catch {
      setStatus(key, 'error')
    } finally {
      noteProgress(key, f.id, null)
      fetching.delete(f.id)
    }
  })()
  fetching.set(f.id, p)
}

/** Register every face of a family. Server faces not kept yet download when a lyric first uses them. */
export function ensureCustomFont(key: CustomFontId): Promise<void> {
  const running = started.get(key)
  if (running) return running
  const p = (async () => {
    setStatus(key, 'loading')
    const fam = await family(key)
    if (!fam) throw new Error('font not found')
    const name = cssFamily(key)
    const faces: FontFace[] = []
    for (const f of fam.faces) {
      let face: FontFace
      if (key.startsWith('local:')) {
        const lf = localFaces.find((l) => l.id === f.id)
        if (!lf) continue
        face = new FontFace(name, await lf.data.arrayBuffer(), descriptors(f))
        await face.load()
      } else {
        const kept = await idbGet<{ data: Blob }>('server', f.id).catch(() => undefined)
        if (kept) {
          face = new FontFace(name, await kept.data.arrayBuffer(), descriptors(f))
          await face.load().catch(() => {})
        } else {
          const standIn = new FontFace(name, `url("${BLANK_FONT}") format("woff2")`, descriptors(f))
          standIn.loaded.then(() => fetchServerFace(key, f, standIn), () => {})
          face = standIn
        }
      }
      document.fonts.add(face)
      faces.push(face)
    }
    registered.set(key, faces)
    announce()
    setStatus(key, 'ready')
  })()
  started.set(key, p)
  p.catch(() => {
    started.delete(key)
    setStatus(key, 'error')
  })
  return p
}

function unregister(key: string) {
  for (const f of registered.get(key) ?? []) document.fonts.delete(f)
  registered.delete(key)
  started.delete(key)
  useCustomFonts.setState((s) => {
    const { [key]: _gone, ...status } = s.status
    return { status }
  })
}

/** try a family again after it failed to load */
export function retryCustomFont(key: CustomFontId) {
  if (useCustomFonts.getState().status[key] !== 'error') return
  unregister(key)
  void ensureCustomFont(key).catch(() => {})
}

/** CSS font-family for a custom font, falling back to the given stack while it loads or for missing glyphs */
export function customStack(key: CustomFontId, fallback: string) {
  if (!started.has(key)) queueMicrotask(() => void ensureCustomFont(key).catch(() => {}))
  return `"${cssFamily(key)}", ${fallback}`
}

/* ---------------- this browser's own fonts ---------------- */

const FORMATS: Record<string, string> = { ttf: 'truetype', otf: 'opentype', woff: 'woff', woff2: 'woff2' }
export const FONT_FILE_ACCEPT = '.ttf,.otf,.woff,.woff2'

function newId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
}

export interface AddResult {
  added: CustomFontId[]
  /** files that are not fonts this browser can use */
  failed: string[]
}

/** Keep font files in this browser. A face with the same family, weight and style replaces the old one. */
export async function addLocalFonts(files: File[]): Promise<AddResult> {
  if (!useCustomFonts.getState().local) await refreshLocalFonts()
  const result: AddResult = { added: [], failed: [] }
  for (const file of files) {
    const format = FORMATS[file.name.split('.').pop()?.toLowerCase() ?? '']
    try {
      if (!format) throw new Error('not a font file')
      const buf = await file.arrayBuffer()
      await new FontFace('liner-font-check', buf).load() // rejects what the browser cannot use
      const meta = (await readFontMeta(buf)) ?? guessFontMeta(file.name)
      const face: LocalFace = { id: newId(), ...meta, format, size: file.size, fileName: file.name, added: Date.now(), data: file }
      const same = localFaces.filter((f) => f.family === face.family && f.weight === face.weight && f.italic === face.italic)
      if (same.length) await idbDelete('local', same.map((f) => f.id))
      await idbPut('local', face)
      localFaces = [...localFaces.filter((f) => !same.includes(f)), face]
      const key = `local:${face.family}` as CustomFontId
      if (!result.added.includes(key)) result.added.push(key)
    } catch (e) {
      if (e instanceof DOMException && e.name === 'QuotaExceededError') throw e
      result.failed.push(file.name)
    }
  }
  if (result.added.length) persistStorage()
  for (const key of result.added) {
    const inUse = started.has(key)
    unregister(key)
    if (inUse) void ensureCustomFont(key).catch(() => {}) // again, with the new faces
  }
  useCustomFonts.setState({ local: group('local', localFaces) })
  return result
}

export async function removeLocalFont(key: CustomFontId) {
  const fam = useCustomFonts.getState().local?.find((f) => f.key === key)
  if (!fam) return
  const ids = fam.faces.map((f) => f.id)
  await idbDelete('local', ids)
  localFaces = localFaces.filter((f) => !ids.includes(f.id))
  unregister(key)
  useCustomFonts.setState({ local: group('local', localFaces) })
}

/** drop the server fonts kept in this browser; they download again when used */
export async function clearServerFontCache() {
  await tx('server', 'readwrite', (s) => void s.clear()).catch(() => {})
  useCustomFonts.setState({ cached: {} })
}

/** the language a custom family is made for, once the lists are in */
export function customFontLang(key: CustomFontId): FontLang | undefined {
  const s = useCustomFonts.getState()
  return (key.startsWith('local:') ? s.local : s.server)?.find((f) => f.key === key)?.lang
}

/** a label for a custom family: the local name first when it has one */
export function customLabel(f: Pick<CustomFamily, 'family' | 'localFamily'>) {
  return f.localFamily ? `${f.localFamily} · ${f.family}` : f.family
}
