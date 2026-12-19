/**
 * A release date (YYYY, YYYY-MM or YYYY-MM-DD) in the interface's language,
 * with no more of it than is known.
 */
export function fmtReleaseDate(date: string | undefined, locale: string): string {
  const [year, month, day] = (date ?? '').split('-').map(Number)
  if (!month) return date ?? ''
  return new Intl.DateTimeFormat(locale, {
    // the year has to be the one shown elsewhere, also in Thai
    calendar: 'gregory',
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    day: day ? 'numeric' : undefined,
  }).format(Date.UTC(year, month - 1, day || 1))
}

/**
 * An album's year and the date of this edition in one line: the date alone when
 * it is of that year, or the year alone. `released` words the date of a reissue,
 * which would otherwise be a second date without a meaning.
 */
export function albumDates(album: { year?: number; releaseDate?: string }, locale: string, released: (date: string) => string): string {
  const date = fmtReleaseDate(album.releaseDate, locale)
  if (!date || !album.year) return date || String(album.year || '')
  return album.releaseDate!.startsWith(String(album.year)) ? date : `${album.year} · ${released(date)}`
}

/** MusicBrainz's date says something the album's does not: another date, or more of the same. */
export const tellsMore = (album: { year?: number; releaseDate?: string }, theirs: string | undefined) =>
  !!theirs && !(album.releaseDate || String(album.year || '')).startsWith(theirs)
