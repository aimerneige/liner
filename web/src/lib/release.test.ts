import { describe, expect, it } from 'vitest'
import type { AlbumDetail, ReleaseImage, Song } from '../api/client'
import { creditLines, filledTargets, guessTarget, onlyDigital, vgmdbUrl } from './release'

const scans = (...types: string[][]): ReleaseImage[] => types.map((t, i) => ({ file: `${i}.jpg`, thumb: `${i}-250.jpg`, types: t }))

it('knows a release without any disc', () => {
  const of = (...formats: (string | undefined)[]) => onlyDigital({ media: formats.map((format, i) => ({ no: i + 1, format, tracks: [] })) })
  expect(of('Digital Media')).toBe(true)
  expect(of('Digital Media', 'Digital Media')).toBe(true)
  expect(of('CD', 'Digital Media')).toBe(false)
  expect(of(undefined)).toBe(false)
  expect(of()).toBe(false)
})

describe('where scans go', () => {
  const guess = (images: ReleaseImage[], o: { plastic: boolean; discs: number[] }) => images.map((im) => guessTarget(images, im, o))

  it('suggests the parts of a plastic case, and a disc for each label', () => {
    const all = scans(['Front'], ['Front', 'Booklet'], ['Back', 'Spine'], ['Tray'], ['Booklet'], ['Medium', 'Raw/Unedited'], ['Medium'], ['Medium'], ['Medium'], ['Obi'], ['Front', 'Watermark'], ['Poster'])
    expect(guess(all, { plastic: true, discs: [1, 2] })).toEqual([
      'booklet', 'booklet', 'inlay', 'inlayInside', 'page', undefined, 'disc:1', 'disc:2', undefined, 'obi', undefined, undefined,
    ])
  })

  it('puts the front and back of a paper case on its one sheet', () => {
    expect(guess(scans(['Front'], ['Back'], ['Tray']), { plastic: false, discs: [1] })).toEqual(['jacket', 'jacket', undefined])
  })

  it('knows the parts that have a picture', () => {
    const assets = [{ kind: 'front' }, { kind: 'disc', discNo: 2 }, { kind: 'cover' }] as AlbumDetail['assets']
    expect([...filledTargets({ assets })]).toEqual(['booklet', 'jacket', 'disc:2', 'cover'])
  })
})

describe('credits', () => {
  const disc = (no: number, n: number) => ({ no, tracks: Array.from({ length: n }, (_, i) => ({ id: `${no}.${i + 1}`, track: i + 1 }) as Song) })
  const track = (composer: string[]) => ({ no: 0, title: '', credits: { composer } })

  it('lists who did which tracks, and no tracks for all of them', () => {
    const songs = { '1.1': track(['A', 'B']), '1.2': track(['A', 'B']), '1.3': track(['A']), '1.4': track(['A', 'B']) }
    expect(creditLines({ discs: [disc(1, 4)] }, songs)).toEqual([
      { role: 'composer', people: [{ name: 'A', tracks: '' }, { name: 'B', tracks: '1–2, 4' }] },
    ])
  })

  it('names the disc when there are several', () => {
    const songs = { '1.1': track(['A']), '2.1': track(['A']), '2.2': track(['A']) }
    expect(creditLines({ discs: [disc(1, 2), disc(2, 2)] }, songs)[0].people).toEqual([{ name: 'A', tracks: '1-1, 2-1–2' }])
  })
})

it('searches VGMdb by catalogue number, then title', () => {
  expect(vgmdbUrl({ vgmdb: 'https://vgmdb.net/album/79', catalogNo: [], title: 'x' })).toBe('https://vgmdb.net/album/79')
  expect(vgmdbUrl({ catalogNo: ['A-1'], title: 'x' })).toBe('https://vgmdb.net/search?q=A-1')
  expect(vgmdbUrl({ catalogNo: [], title: 'a b' })).toBe('https://vgmdb.net/search?q=a%20b')
})
