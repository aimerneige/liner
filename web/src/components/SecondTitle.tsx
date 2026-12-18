import type { Song } from '../api/client'
import { useI18nStore } from '../i18n'
import { secondTitle, useSecondTitle } from '../lib/songTitles'

/** the song's title in another language, or undefined, as the settings ask */
export function useSecondTitleOf(song: Song | undefined) {
  const pref = useSecondTitle((s) => s.pref)
  const locale = useI18nStore((s) => s.locale)
  return song && secondTitle(song, pref, locale)
}

export function SecondTitle({ song, className }: { song: Song; className: string }) {
  const title = useSecondTitleOf(song)
  return title ? <span className={className}>{title}</span> : null
}
