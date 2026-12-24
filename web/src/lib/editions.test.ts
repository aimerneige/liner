import { describe, expect, it } from 'vitest'
import type { Editions } from '../api/client'
import { editionsInput } from './editions'

const group = (album: string, song: string) => ({ album, label: '', format: 'FLAC', songs: [song], titles: [song] })
const data = (...albums: string[]): Editions => ({ base: 'al', split: albums.some((a) => a !== 'al'), groups: albums.map((a, i) => group(a, 's' + i)) })

describe('editionsInput', () => {
  it('leaves the main group on the album, whichever it is', () => {
    expect(editionsInput(data('al', 'al'), ['24bit', ' CD '], 1)).toEqual({ main: 'CD', editions: [{ id: undefined, label: '24bit', songs: ['s0'] }] })
  })
  it('puts discs with one label together, and unlabelled ones with the main group', () => {
    const r = editionsInput(data('al', 'al', 'al', 'al', 'al'), ['CD', 'cd', 'Hi-res', 'hi-res ', ''], 0)
    expect(r).toEqual({ main: 'CD', editions: [{ id: undefined, label: 'Hi-res', songs: ['s2', 's3'] }] })
  })
  it('keeps the id of an edition that is renamed', () => {
    expect(editionsInput(data('al', 'al~1'), ['', 'New name'], 0).editions).toEqual([{ id: 'al~1', label: 'New name', songs: ['s1'] }])
  })
  it('gives an id to only one of two parts', () => {
    expect(editionsInput(data('al', 'al~1', 'al~1'), ['', 'a', 'b'], 0).editions.map((e) => e.id)).toEqual(['al~1', undefined])
  })
  it('is nothing without labels', () => {
    expect(editionsInput(data('al', 'al'), ['', ''], 0).editions).toEqual([])
  })
})
