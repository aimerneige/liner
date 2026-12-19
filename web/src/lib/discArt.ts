import { useEffect, useState } from 'react'
import { api, type AlbumDetail } from '../api/client'
import { recordableLabel } from '../packaging/liner'
import type { DiscArtwork } from '../packaging/types'
import { usePlayer } from '../store/player'
import { albumCache } from './cache'

const loading = new Map<string, Promise<AlbumDetail | undefined>>()

const listeners = new Set<(album: AlbumDetail) => void>()

/** Editing the current album does not change the playing track or disc number. */
export function cacheEditedAlbum(album: AlbumDetail) {
  albumCache.set(album.id, album)
  for (const update of listeners) update(album)
}

const isDetail = (a: unknown): a is AlbumDetail => !!a && Array.isArray((a as AlbumDetail).discs)

/** the custom or handwritten label of an album's disc, if any (undefined: draw the cover) */
function labelOf(a: AlbumDetail, discNo: number) {
  return a.discs.find((d) => d.no === discNo)?.artUrl ?? recordableLabel(a, discNo)
}

/**
 * The disc label for a playing song's disc. Album details are
 * fetched once per album (and shared with the album page's cache).
 */
export function useDiscArt(albumId: string | undefined, discNo: number | undefined): DiscArtwork | undefined {
  const no = discNo || 1
  const known = albumId ? albumCache.get(albumId) : undefined
  const [art, setArt] = useState<DiscArtwork | undefined>(() => (isDetail(known) ? labelOf(known, no) : undefined))
  useEffect(() => {
    if (!albumId) return setArt(undefined)
    const update = (album: AlbumDetail) => {
      if (album.id === albumId) setArt(labelOf(album, no))
    }
    listeners.add(update)
    const unsubscribe = () => { listeners.delete(update) }
    const cached = albumCache.get(albumId)
    if (isDetail(cached)) {
      update(cached)
      return unsubscribe
    }
    setArt(undefined)
    let alive = true
    let p = loading.get(albumId)
    if (!p) {
      p = api
        .album(albumId)
        .then((d) => {
          // An edit made during the request takes precedence over the old response.
          const current = albumCache.get(albumId)
          if (isDetail(current)) return current
          // A restored queue can predate edits made on another device.
          usePlayer.getState().syncSongDetails(d.discs.flatMap((disc) => disc.tracks))
          albumCache.set(albumId, d)
          return d
        })
        .catch(() => undefined)
        .finally(() => loading.delete(albumId))
      loading.set(albumId, p)
    }
    void p.then((d) => alive && d && setArt(labelOf(d, no)))
    return () => {
      unsubscribe()
      alive = false
    }
  }, [albumId, no])
  return art
}
