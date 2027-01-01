/**
 * What the spellings of one genre have in common, as J-Pop, JPOP and j pop:
 * width, case, spaces and hyphens do not count. Words that mean the same are
 * not guessed at. foldGenre in server/internal/api/genres.go does the same.
 */
export const foldGenre = (genre: string) => {
  const g = genre.normalize('NFKC').toLowerCase().trim()
  return g.replace(/[\s_\p{Pd}\u2212]+/gu, '') || g
}

export interface Genre {
  /** see foldGenre */
  key: string
  /** the most common spelling */
  name: string
}

/** The genres of the albums, those with the most albums first. */
export function genresOf(albums: { genre?: string }[]): Genre[] {
  const by = new Map<string, { albums: number; names: Map<string, number> }>()
  for (const a of albums) {
    const name = a.genre?.trim()
    if (!name) continue
    const key = foldGenre(name)
    const g = by.get(key) ?? { albums: 0, names: new Map<string, number>() }
    by.set(key, g)
    g.albums++
    g.names.set(name, (g.names.get(name) ?? 0) + 1)
  }
  return [...by]
    .sort(([, a], [, b]) => b.albums - a.albums)
    .map(([key, g]) => ({ key, name: [...g.names].sort(([a, n], [b, m]) => m - n || (a < b ? -1 : 1))[0][0] }))
}
