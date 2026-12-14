import { useEffect, useState } from 'react'
import { api, type AlbumDetail } from '../api/client'
import { usePlayer } from '../store/player'
import { albumCache } from './cache'

const loading = new Map<string, Promise<AlbumDetail | undefined>>()

const isDetail = (a: unknown): a is AlbumDetail => !!a && Array.isArray((a as AlbumDetail).discs)

/** the uploaded label of an album's disc, if any (undefined: draw the cover) */
function labelOf(a: AlbumDetail, discNo: number) {
  return a.discs.find((d) => d.no === discNo)?.artUrl
}

/**
 * The uploaded disc label for a playing song's disc. Album details are
 * fetched once per album (and shared with the album page's cache).
 */
export function useDiscArt(albumId: string | undefined, discNo: number | undefined): string | undefined {
  const no = discNo || 1
  const known = albumId ? albumCache.get(albumId) : undefined
  const [art, setArt] = useState<string | undefined>(() => (isDetail(known) ? labelOf(known, no) : undefined))
  useEffect(() => {
    if (!albumId) return setArt(undefined)
    const cached = albumCache.get(albumId)
    if (isDetail(cached)) return setArt(labelOf(cached, no))
    setArt(undefined)
    let alive = true
    let p = loading.get(albumId)
    if (!p) {
      p = api
        .album(albumId)
        .then((d) => {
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
      alive = false
    }
  }, [albumId, no])
  return art
}
