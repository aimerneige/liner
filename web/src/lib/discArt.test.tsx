import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import type { AlbumDetail } from '../api/client'
import { albumCache } from './cache'
import { cacheEditedAlbum, useDiscArt } from './discArt'

vi.mock('../store/player', () => ({ usePlayer: {} }))

it('updates the playing disc when inserts are removed or restored without changing tracks', () => {
  const album: AlbumDetail = {
    id: 'playing', name: '蓝色时刻', artist: 'North Atlantic', songCount: 1, duration: 240,
    coverUrl: '/cover', sourceCoverUrl: '/cover', starred: false, original: { name: '蓝色时刻', artist: 'North Atlantic' }, notes: '', obiText: '',
    discs: [{ no: 1, tracks: [] }], assets: [], booklet: [], extras: [], photos: [], canEdit: true,
  }
  function Player() {
    const art = useDiscArt(album.id, 1)
    return typeof art === 'object' ? art.title + ' / ' + art.artist : art ?? 'cover'
  }
  const el = document.createElement('div')
  const root = createRoot(el)
  albumCache.set(album.id, album)
  try {
    flushSync(() => root.render(<Player />))
    expect(el.textContent).toBe('cover')
    flushSync(() => cacheEditedAlbum({ ...album, packaging: { blankCase: true } }))
    expect(el.textContent).toBe('蓝色时刻 / North Atlantic')
    flushSync(() => cacheEditedAlbum(album))
    expect(el.textContent).toBe('cover')
  } finally {
    root.unmount()
    albumCache.delete(album.id)
  }
})
