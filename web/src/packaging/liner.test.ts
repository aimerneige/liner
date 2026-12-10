import { describe, expect, it } from 'vitest'
import type { Album, AlbumDetail } from '../api/client'
import { caseArt } from './caseArt'
import { packAlbum } from './liner'

const baseAlbum: Album = {
  id: 'al-1',
  name: 'After Hours',
  artist: 'Test Artist',
  year: 2024,
  genre: 'Electronic',
  songCount: 4,
  duration: 900,
  starred: false,
  coverUrl: '/api/cover/c1',
  sourceCoverUrl: '/api/cover/c1',
}

const detailAlbum: AlbumDetail = {
  ...baseAlbum,
  original: { name: baseAlbum.name, artist: baseAlbum.artist },
  notes: '',
  obiText: '',
  discs: [
    { no: 1, tracks: [] },
    { no: 2, tracks: [] },
  ],
  assets: [],
  booklet: [],
  canEdit: true,
}

describe('packAlbum disc cover fill', () => {
  it('fills selected discs with the album cover while keeping others generated', () => {
    const packed = packAlbum({ ...detailAlbum, packaging: { discCoverFill: { '1': true } } })
    const art = caseArt(packed, 0)
    expect(art.discs[0]).toBe('/api/cover/c1?size=600')
    expect(art.discs[1]).toContain('data:image/svg+xml')
  })

  it('prefers uploaded disc labels over cover fill', () => {
    const packed = packAlbum({
      ...detailAlbum,
      packaging: { discCoverFill: { '1': true } },
      assets: [{ id: 9, kind: 'disc', discNo: 1, url: '/api/assets/9', width: 800, height: 800 }],
    })
    const art = caseArt(packed, 0)
    expect(art.discs[0]).toBe('/api/assets/9')
  })

  it('also reflects disc 1 cover fill on summary album before detail loads', () => {
    const packed = packAlbum({ ...baseAlbum, packaging: { discCoverFill: { '1': true } } })
    const art = caseArt(packed, 0)
    expect(art.disc).toBe('/api/cover/c1?size=600')
  })
})
