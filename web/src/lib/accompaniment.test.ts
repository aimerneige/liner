import { describe, expect, it } from 'vitest'
import type { Song } from '../api/client'
import { guessAccompaniment, isLikelyAccompaniment, sortAccompanimentCandidates } from './accompaniment'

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
