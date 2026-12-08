// Liner version of cd-cabinet's collection store. Same state and actions as
// the original (so Shelf, ActiveCD and AlbumEditor work unchanged), but the
// collection is the Navidrome library and changes are saved through Liner's
// API instead of IndexedDB.
import { create } from 'zustand'
import { api, sized } from '../../api/client'
import type { Album } from '../types/album'
import { getCaseDepth, STANDARD_CASE_DEPTH } from '../lib/album'
import { readCoverPalette } from '../lib/coverPalette'
import { DEFAULT_COLOR, fromDetail, fromSummary, saveToLiner } from '../liner'

interface CollectionState {
  albums: Album[]
  activeAlbumId: string | null
  editMode: boolean
  ready: boolean
  saving: boolean
  storageError: string | null
  loadFailed: boolean
  initialize: () => Promise<void>
  /** fetch discs, tracks, packaging artwork and booklet of one album */
  loadDetail: (id: string) => Promise<Album>
  saveAlbum: (album: Album) => Promise<void>
  deleteAlbum: (id: string) => Promise<void>
  retrySave: () => Promise<void>
  openAlbum: (id: string) => void
  closeAlbum: () => void
  toggleEdit: () => void
  reorderAlbum: (id: string, overId: string) => void
}

/** cd-cabinet fills a shelf with up to 24 standard cases */
const SHELF_UNITS = 24

function shelve(sorted: Album[]): Album[] {
  let shelf = 1
  let units = 0
  let order = 0
  return sorted.map((album) => {
    const u = getCaseDepth(album) / STANDARD_CASE_DEPTH
    if (units + u > SHELF_UNITS && units > 0) {
      shelf += 1
      units = 0
      order = 0
    }
    units += u
    return { ...album, shelfId: `shelf-${shelf}`, order: order++ }
  })
}

const shelfNo = (a: Album) => Number(a.shelfId.split('-')[1]) || 0
const byShelf = (a: Album, b: Album) => shelfNo(a) - shelfNo(b) || a.order - b.order

// Spine colours for albums nobody has styled yet, sampled from the cover.
const COLOR_KEY = 'liner.cabinet.colors'
const autoColors: Record<string, [string, string]> = (() => {
  try {
    return JSON.parse(localStorage.getItem(COLOR_KEY) ?? '{}')
  } catch {
    return {}
  }
})()
let colorTimer = 0
function rememberColor(cover: string, color: string, ink: string) {
  autoColors[cover] = [color, ink]
  clearTimeout(colorTimer)
  colorTimer = window.setTimeout(() => {
    try {
      localStorage.setItem(COLOR_KEY, JSON.stringify(autoColors))
    } catch {
      /* quota */
    }
  }, 500)
}

let initialization: Promise<void> | null = null
let reorderQueue: Promise<unknown> = Promise.resolve()
/** albums whose colour is unset on the server (sampled from the cover instead) */
const unstyled = new Set<string>()

export const useCollection = create<CollectionState>((set, get) => {
  const replace = (album: Album) =>
    set((s) => ({ albums: s.albums.map((a) => (a.id === album.id ? { ...album, shelfId: a.shelfId, order: a.order } : a)) }))

  async function sampleColors() {
    const todo = get().albums.filter((a) => unstyled.has(a.id) && !autoColors[a.coverUrl])
    let i = 0
    const worker = async () => {
      while (i < todo.length) {
        const album = todo[i++]
        try {
          const p = await readCoverPalette(sized(album.coverUrl, 64) ?? album.coverUrl)
          rememberColor(album.coverUrl, p.color, p.ink)
          const current = get().albums.find((a) => a.id === album.id)
          if (current && unstyled.has(album.id)) replace({ ...current, color: p.color, ink: p.ink })
        } catch {
          /* keep the default colour */
        }
      }
    }
    await Promise.all([worker(), worker(), worker()])
  }

  return {
    albums: [],
    activeAlbumId: null,
    editMode: false,
    ready: false,
    saving: false,
    storageError: null,
    loadFailed: false,

    initialize: () => {
      if (get().ready) return Promise.resolve()
      if (initialization) return initialization
      initialization = (async () => {
        try {
          const list = []
          for (let offset = 0; ; offset += 500) {
            const page = await api.albums('alphabeticalByName', 500, offset)
            list.push(...page.albums)
            if (!page.hasMore) break
          }
          const previous = new Map(get().albums.map((a) => [a.id, a]))
          const albums = list.map((v, index) => {
            const a = fromSummary(v, previous.get(v.id))
            if (!v.color) {
              unstyled.add(v.id)
              const cached = autoColors[a.coverUrl]
              if (cached) [a.color, a.ink] = cached
            } else unstyled.delete(v.id)
            return { a, pos: v.shelfOrder ?? Number.MAX_SAFE_INTEGER, index }
          })
          albums.sort((x, y) => x.pos - y.pos || x.index - y.index)
          set({ albums: shelve(albums.map((x) => x.a)), ready: true, loadFailed: false, storageError: null })
          void sampleColors()
        } catch {
          set({ ready: true, loadFailed: true, storageError: 'Your saved collection could not be loaded.' })
        } finally {
          initialization = null
        }
      })()
      return initialization
    },

    loadDetail: async (id) => {
      const current = get().albums.find((a) => a.id === id)
      const album = fromDetail(await api.album(id), current)
      if (unstyled.has(id) && current?.color && current.color !== DEFAULT_COLOR && album.color === DEFAULT_COLOR) {
        album.color = current.color
        album.ink = current.ink
      }
      if (current) replace(album)
      else set((s) => ({ albums: [...s.albums, album] }))
      return get().albums.find((a) => a.id === id) ?? album
    },

    saveAlbum: async (album) => {
      const prev = get().albums.find((a) => a.id === album.id)
      if (!prev) throw new Error('unknown album')
      set({ saving: true, storageError: null })
      try {
        await saveToLiner(album, prev)
        unstyled.delete(album.id)
        await get().loadDetail(album.id)
        set({ saving: false })
      } catch (e) {
        set({ saving: false, storageError: 'Your changes could not be saved.' })
        // reload what did get saved
        void get().loadDetail(album.id).catch(() => undefined)
        throw e
      }
    },

    deleteAlbum: async () => {
      throw new Error('Albums come from Navidrome and cannot be deleted here.')
    },

    retrySave: async () => {
      set({ ready: false, storageError: null })
      await get().initialize()
    },

    openAlbum: (id) => set({ activeAlbumId: id }),
    closeAlbum: () => set({ activeAlbumId: null }),
    toggleEdit: () => set((state) => ({ editMode: !state.editMode })),

    reorderAlbum: (id, overId) => {
      const previous = get().albums
      set((state) => {
        const source = state.albums.find((a) => a.id === id)
        const target = state.albums.find((a) => a.id === overId)
        if (!source || !target || id === overId || source.shelfId !== target.shelfId) return state
        const shelf = state.albums.filter((a) => a.shelfId === source.shelfId).sort((a, b) => a.order - b.order)
        const targetIndex = shelf.indexOf(target)
        shelf.splice(shelf.indexOf(source), 1)
        shelf.splice(targetIndex, 0, source)
        return {
          albums: state.albums.map((a) =>
            a.shelfId === source.shelfId ? { ...a, order: shelf.findIndex((item) => item.id === a.id) } : a,
          ),
        }
      })
      if (get().albums === previous) return
      const ids = [...get().albums].sort(byShelf).map((a) => a.id)
      set({ saving: true, storageError: null })
      const op = reorderQueue
        .catch(() => undefined)
        .then(() => api.saveShelfOrder(ids))
      reorderQueue = op
      op.then(
        () => reorderQueue === op && set({ saving: false }),
        () => reorderQueue === op && set({ saving: false, storageError: 'Your changes could not be saved.' }),
      )
    },
  }
})
