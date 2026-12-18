import { describe, expect, it } from 'vitest'
import type { AlbumDetail, ReleaseImage, Song } from '../api/client'
import { creditLines, filledTargets, guessTargets, onlyDigital, vgmdbUrl, type ScanTarget } from './release'

const scans = (...types: string[][]): ReleaseImage[] => types.map((t, i) => ({ file: `${i}.jpg`, thumb: `${i}-250.jpg`, types: t }))
const none = new Set<ScanTarget>()

it('knows a release without any disc', () => {
  const of = (...formats: (string | undefined)[]) => onlyDigital({ media: formats.map((format, i) => ({ no: i + 1, format, tracks: [] })) })
  expect(of('Digital Media')).toBe(true)
  expect(of('Digital Media', 'Digital Media')).toBe(true)
  expect(of('CD', 'Digital Media')).toBe(false)
  expect(of(undefined)).toBe(false)
  expect(of()).toBe(false)
})

describe('where scans go', () => {
  const all = scans(['Front'], ['Front'], ['Back', 'Spine'], ['Tray'], ['Booklet'], ['Booklet'], ['Medium'], ['Medium'], ['Medium'], ['Obi'], ['Front', 'Raw/Unedited'], ['Poster'])

  it('gives every part of a plastic case one scan and the booklet all its pages', () => {
    expect(guessTargets(all, { plastic: true, discs: [1, 2], filled: none })).toEqual([
      'booklet', undefined, 'inlay', 'inlayInside', 'page', 'page', 'disc:1', 'disc:2', undefined, 'obi', undefined, undefined,
    ])
  })

  it('puts the front and back of a paper case on its one sheet', () => {
    expect(guessTargets(scans(['Front'], ['Back'], ['Tray'], ['Back']), { plastic: false, discs: [1], filled: none })).toEqual(['jacket', 'jacket', undefined, undefined])
  })

  it('prefers the unfolded booklet cover to the front alone', () => {
    expect(guessTargets(scans(['Front'], ['Front', 'Booklet']), { plastic: true, discs: [1], filled: none })).toEqual([undefined, 'booklet'])
  })

  it('leaves parts with an upload alone', () => {
    const filled = filledTargets({
      assets: [{ kind: 'front' }, { kind: 'disc', discNo: 1 }, { kind: 'cover' }] as AlbumDetail['assets'],
      booklet: [{ imageUrl: '/x' }] as AlbumDetail['booklet'],
    })
    expect(guessTargets(all, { plastic: true, discs: [1, 2], filled })).toEqual([
      undefined, undefined, 'inlay', 'inlayInside', undefined, undefined, 'disc:2', undefined, undefined, 'obi', undefined, undefined,
    ])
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
