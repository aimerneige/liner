import { create } from 'zustand'
import { api, type Photo } from '../api/client'

/** whose photos a song shows: its album, then its artists (the song's own first) */
export interface PhotoOwners {
  albumId?: string
  artistIds: string[]
}

/**
 * The photos to show for a song: the album's own when it has any, which were
 * chosen for it; otherwise every photo of its artists.
 */
export function pickPhotos(all: Photo[], owners: PhotoOwners): Photo[] {
  const album = owners.albumId ? all.filter((p) => p.albumId === owners.albumId) : []
  if (album.length) return album
  return owners.artistIds.flatMap((id) => all.filter((p) => p.artistId === id))
}

export const ownersKey = (o: PhotoOwners) => [o.albumId ?? '', ...o.artistIds].join('\n')

interface PhotoState {
  /** key of the owners the photos belong to */
  key: string
  /** undefined while loading */
  photos: Photo[] | undefined
  /** force: load again even when these owners' photos are shown */
  load: (owners: PhotoOwners, force?: boolean) => void
}

// the photos of recent owner sets: songs of one album follow each other
const cache = new Map<string, Photo[]>()
let pending: AbortController | undefined

export const usePhotos = create<PhotoState>((set, get) => ({
  key: '',
  photos: [],
  load: (owners, force = false) => {
    const key = ownersKey(owners)
    const same = key === get().key
    // shown, or on its way
    if (same && !force && (get().photos || pending)) return
    pending?.abort()
    pending = undefined
    const hit = cache.get(key)
    if (hit || (!owners.albumId && !owners.artistIds.length)) {
      set({ key, photos: hit ?? [] })
      return
    }
    // a reload keeps what is shown until the new list is in
    set({ key, photos: same ? get().photos : undefined })
    const ctrl = new AbortController()
    pending = ctrl
    const ids = [...new Set(owners.artistIds)]
    api
      .photos(owners.albumId ? [owners.albumId] : [], ids, ctrl.signal)
      .finally(() => {
        if (pending === ctrl) pending = undefined
      })
      .then((all) => {
        const photos = pickPhotos(all, { albumId: owners.albumId, artistIds: ids })
        if (cache.size > 50) cache.delete(cache.keys().next().value!)
        cache.set(key, photos)
        if (get().key === key) set({ photos })
      })
      .catch(() => {
        // the usual background then; try again on the next song
        if (!ctrl.signal.aborted && get().key === key) set({ photos: [] })
      })
  },
}))

/** after photos were added or removed: the player picks them up at once */
export function forgetPhotos() {
  cache.clear()
  const { key } = usePhotos.getState()
  if (!key) return
  const owners = key.split('\n')
  usePhotos.getState().load({ albumId: owners[0] || undefined, artistIds: owners.slice(1) }, true)
}
