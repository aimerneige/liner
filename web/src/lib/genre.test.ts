import { describe, expect, it } from 'vitest'
import { foldGenre, genresOf } from './genre'

describe('genres', () => {
  // the same spellings as in server/internal/api/genres_test.go
  it.each([
    ['jpop', ['JPop', 'J-POP', 'J-Pop', 'JPOP', 'j pop', ' J_Pop ', 'Ｊ－ＰＯＰ', 'J‐Pop', 'J–Pop', 'J−Pop', 'J　Pop']],
    ['hiphop', ['Hip-Hop', 'Hip Hop', 'HipHop']],
    ['pop', ['Pop', 'pop']],
    ['r&b', ['R&B', 'r & b']],
    ['rnb', ['RnB']],
    ['pop/rock', ['Pop/Rock', 'Pop / Rock']],
    ['ロック(日本)', ['ロック (日本)', 'ロック（日本）']],
    ['サウンドトラック', ['サウンドトラック', 'ｻｳﾝﾄﾞﾄﾗｯｸ']],
    ['-', ['-', ' - ']],
    ['', ['', '  ']],
  ])('%s is one genre however it is spelled', (key, spellings) => {
    for (const s of spellings) expect(foldGenre(s)).toBe(key)
  })

  it('go by their most common spelling, those of most albums first', () => {
    const albums = ['Pop', 'J-POP', 'JPop', 'Pop', 'JPop ', 'JPOP', undefined, '', ' '].map((genre) => ({ genre }))
    expect(genresOf(albums)).toEqual([{ key: 'jpop', name: 'JPop' }, { key: 'pop', name: 'Pop' }])
  })

  it('do not depend on the order of the albums when spellings are as common', () => {
    const albums = [{ genre: 'anime' }, { genre: 'Anime' }]
    expect(genresOf(albums)).toEqual([{ key: 'anime', name: 'Anime' }])
    expect(genresOf(albums.reverse())).toEqual([{ key: 'anime', name: 'Anime' }])
  })
})
