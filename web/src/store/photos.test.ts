import { describe, expect, it } from 'vitest'
import type { Photo } from '../api/client'
import { pickPhotos } from './photos'
import { backdropPhotos, fills } from '../lumina/visual/PhotoBackdrop'

const p = (id: number, owner: { albumId?: string; artistId?: string }): Photo => ({ id, url: `/api/assets/${id}`, width: 10, height: 10, ...owner })

describe('pickPhotos', () => {
  const all = [p(1, { artistId: 'b' }), p(2, { albumId: 'al' }), p(3, { artistId: 'a' }), p(4, { albumId: 'al' })]

  it("prefers the album's own photos", () => {
    expect(pickPhotos(all, { albumId: 'al', artistIds: ['a', 'b'] }).map((x) => x.id)).toEqual([2, 4])
  })

  it("falls back to the artists' photos, in the order of the artists", () => {
    expect(pickPhotos(all, { albumId: 'other', artistIds: ['a', 'b'] }).map((x) => x.id)).toEqual([3, 1])
    expect(pickPhotos(all, { artistIds: [] })).toEqual([])
  })
})

describe('backdropPhotos', () => {
  const photos = [{ url: '/api/assets/1', width: 1, height: 1 }]
  it('shows photos in photo and auto mode only', () => {
    expect(backdropPhotos({ photos }, 'photo')).toBe(photos)
    expect(backdropPhotos({ photos }, 'auto')).toBe(photos)
    expect(backdropPhotos({ photos }, 'cover')).toBeNull()
  })
  it('waits while loading and keeps the usual background without photos', () => {
    expect(backdropPhotos({}, 'photo')).toBe('wait')
    expect(backdropPhotos({ photos: [] }, 'photo')).toBeNull()
  })
})

describe('fills', () => {
  const wide = { width: 1920, height: 1080 }
  it('crops photos close to the screen shape and shows the rest whole', () => {
    expect(fills({ width: 4000, height: 2600 }, wide)).toBe(true)
    expect(fills({ width: 3000, height: 4000 }, wide)).toBe(false)
    expect(fills({ width: 0, height: 0 }, wide)).toBe(true)
  })
})
