import { describe, expect, it } from 'vitest'
import type { Song } from '../api/client'
import {
  guessAccompaniment,
  isAccompanimentTrack,
  isLikelyAccompaniment,
  sortAccompanimentCandidates,
  sortVocalCandidates,
} from './accompaniment'

function song(id: string, title: string, duration = 240): Song {
  return {
    id,
    title,
    album: 'Single',
    albumId: 'alb-1',
    artist: 'Artist',
    track: 1,
    discNumber: 1,
    duration,
    coverUrl: '',
    starred: false,
    hasLyrics: false,
  }
}

describe('accompaniment helpers', () => {
  it('detects common instrumental / off-vocal titles', () => {
    expect(isLikelyAccompaniment('Hikari (Instrumental)')).toBe(true)
    expect(isLikelyAccompaniment('Hikari -off vocal-')).toBe(true)
    expect(isLikelyAccompaniment('光 (伴奏)')).toBe(true)
    expect(isLikelyAccompaniment('Song [Inst.]')).toBe(true)
    expect(isLikelyAccompaniment('Hikari')).toBe(false)
  })

  it('sorts matching accompaniment tracks first and excludes the song itself', () => {
    const vocal = song('1', 'Starlight', 240)
    const coupling = song('2', 'Moonbeam', 210)
    const couplingInst = song('3', 'Moonbeam (Instrumental)', 210)
    const vocalInst = song('4', 'Starlight -off vocal-', 241)
    const sorted = sortAccompanimentCandidates([vocal, coupling, couplingInst, vocalInst], vocal)
    expect(sorted.map((s) => s.id)).toEqual(['4', '3', '2'])
  })

  it('guesses confident accompaniment match for vocal tracks but not for instrumentals', () => {
    const tracks = [
      song('1', 'Starlight', 240),
      song('2', 'Moonbeam', 210),
      song('3', 'Starlight (Instrumental)', 240),
      song('4', 'Moonbeam (伴奏)', 211),
    ]
    expect(guessAccompaniment(tracks, tracks[0])?.id).toBe('3')
    expect(guessAccompaniment(tracks, tracks[1])?.id).toBe('4')
    expect(guessAccompaniment(tracks, tracks[2])).toBeUndefined()
  })
})

describe('hand-set song kinds', () => {
  const song = (id: string, title: string, kind?: Song['kind']): Song =>
    ({ id, title, duration: 200, kind }) as Song
  it('treats a track marked as accompaniment as a likely match', () => {
    const vocal = song('v', 'Blue Hour')
    const acc = song('a', 'Blue Hour', 'accompaniment')
    const other = song('o', 'Something Else')
    expect(sortAccompanimentCandidates([other, acc, vocal], vocal)[0].id).toBe('a')
  })
  it('does not guess an accompaniment for a marked song', () => {
    const tracks = [song('v', 'Blue Hour', 'instrumental'), song('a', 'Blue Hour (Instrumental)')]
    expect(guessAccompaniment(tracks, tracks[0])).toBeUndefined()
  })
})

describe('binding from the accompaniment side', () => {
  const s = (id: string, title: string, extra: Partial<Song> = {}): Song => ({ id, title, duration: 200, ...extra }) as Song
  it('recognises accompaniment tracks', () => {
    expect(isAccompanimentTrack(s('a', 'Song (Instrumental)'))).toBe(true)
    expect(isAccompanimentTrack(s('b', 'Song', { kind: 'accompaniment' }))).toBe(true)
    expect(isAccompanimentTrack(s('c', 'Song', { vocalSongId: 'x' }))).toBe(true)
    expect(isAccompanimentTrack(s('d', 'Song'))).toBe(false)
  })
  it('puts the matching original first and other accompaniments last', () => {
    const acc = s('a', 'Blue Hour (off vocal)')
    const tracks = [s('x', 'Other (Instrumental)'), s('o', 'Other'), s('v', 'Blue Hour'), acc]
    expect(sortVocalCandidates(tracks, acc).map((t) => t.id)).toEqual(['v', 'o', 'x'])
  })
})
