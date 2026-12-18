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

/** MusicBrainz's date says something the album's does not: another date, or more of the same. */
export const tellsMore = (mine: string | undefined, theirs: string | undefined) => !!theirs && !mine?.startsWith(theirs)
