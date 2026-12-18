import { create } from 'zustand'
import type { Song } from '../api/client'
import { t } from '../i18n'
import { langMatch, langName, TRANSLATION_LANGS, UNKNOWN_LANG } from '../lyrics/langs'

/** Japanese in Latin letters */
export const ROMAJI = 'ja-Latn'
/** the languages a title can be given in: the interface's, and romaji */
export const TITLE_LANGS: readonly string[] = [...TRANSLATION_LANGS, ROMAJI]

type Titled = Pick<Song, 'title' | 'originalTitle' | 'titles' | 'titleLang'>

/** a title's language in the interface language; "und" is a name of no stated language */
export function titleLangName(lang: string, locale: string) {
  if (lang === UNKNOWN_LANG) return t('packaging.editor.titles.custom')
  if (lang === ROMAJI) return t('packaging.editor.titles.romaji')
  return langName(lang, locale)
}

/** `langs` in the order the interface lists them, others last */
export function sortLangs(langs: Iterable<string>) {
  const rank = (l: string) => (l === UNKNOWN_LANG ? -1 : TITLE_LANGS.includes(l) ? TITLE_LANGS.indexOf(l) : TITLE_LANGS.length)
  return [...new Set(langs)].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
}

const CJK = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Han}]/u

/** which letters a title is written in, as far as that tells languages apart */
function scriptOf(s: string) {
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(s)) return 'kana'
  if (/\p{Script=Hangul}/u.test(s)) return 'hangul'
  if (/\p{Script=Han}/u.test(s)) return 'han'
  if (/\p{Script=Cyrillic}/u.test(s)) return 'cyrillic'
  if (/\p{Script=Thai}/u.test(s)) return 'thai'
  return 'latin'
}

const fold = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, '')

/** Every title the song goes by, the file's and the one shown first. */
export function allTitles(s: Titled): string[] {
  return [...new Set([s.originalTitle ?? s.title, s.title, ...Object.values(s.titles ?? {})])]
}

/**
 * The title that tells most of the language the song is in, whichever is
 * shown: the file's, unless that is in Latin letters and another is not.
 */
export function nativeTitle(s: Titled): string {
  const file = s.originalTitle ?? s.title
  const own = ['ja', 'ko', ...Object.keys(s.titles ?? {})].map((l) => s.titles?.[l] ?? '')
  return [file, ...own].find((x) => CJK.test(x)) ?? file
}

/** 'auto', 'off' or a language tag */
export type SecondTitlePref = string

/**
 * The title to show small below the main one. Titles whose language nobody
 * stated, the file's above all, count as another language only when written in
 * other letters; otherwise they are the same title tidied up.
 */
export function secondTitle(s: Titled, pref: SecondTitlePref, locale: string): string | undefined {
  if (pref === 'off') return undefined
  const others = Object.entries(s.titles ?? {}).filter(([lang, x]) => lang !== s.titleLang && fold(x) !== fold(s.title))
  const named = others.filter(([lang]) => lang !== UNKNOWN_LANG)
  const best = (want: string) => {
    let found: string | undefined
    let score = 0
    for (const [lang, x] of named) {
      // romaji serves nobody who asked for Japanese
      const n = (lang === ROMAJI) !== (want === ROMAJI) ? 0 : langMatch(lang, want)
      if (n > score) [found, score] = [x, n]
    }
    return found
  }
  if (pref !== 'auto') return best(pref)
  const shown = scriptOf(s.title)
  const unnamed = [s.originalTitle, s.titles?.[UNKNOWN_LANG]].find((x) => {
    const other = x && scriptOf(x)
    // next to kana, a title all in Chinese characters is Japanese too
    return other && other !== shown && !(shown === 'kana' && other === 'han')
  })
  return best(locale) ?? unnamed ?? best('en') ?? sortLangs(named.map(([l]) => l)).map((l) => s.titles![l])[0]
}

const KEY = 'liner.secondTitle'

function load(): SecondTitlePref {
  try {
    const v = localStorage.getItem(KEY)
    return v && (v === 'off' || TITLE_LANGS.includes(v)) ? v : 'auto'
  } catch {
    return 'auto'
  }
}

/** Which second title to show, kept in this browser. */
export const useSecondTitle = create<{ pref: SecondTitlePref; setPref: (pref: SecondTitlePref) => void }>((set) => ({
  pref: load(),
  setPref(pref) {
    try {
      localStorage.setItem(KEY, pref)
    } catch {
      /* storage unavailable */
    }
    set({ pref })
  },
}))

/* ---- editing ------------------------------------------------------------ */

export interface SongNames {
  /** the language shown; '' = the file's title */
  main: string
  titles: Record<string, string>
}

export const fileTitle = (s: Titled) => s.originalTitle ?? s.title
export const namesOf = (s: Titled): SongNames => ({ main: s.titleLang ?? '', titles: s.titles ?? {} })

/** What will be saved: without empty titles, or a custom name that is the file's. */
export function tidyNames(n: SongNames, file: string): SongNames {
  const titles = Object.fromEntries(
    Object.entries(n.titles)
      .map(([l, x]) => [l, x.trim()] as const)
      .filter(([l, x]) => x && !(l === UNKNOWN_LANG && x === file))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  )
  return { main: n.main in titles ? n.main : '', titles }
}

export const sameNames = (a: SongNames, b: SongNames) => JSON.stringify([a.main, a.titles]) === JSON.stringify([b.main, b.titles])

/**
 * A pasted tracklist as titles, one per line. Track numbers and lengths are
 * taken off when every line has them, the numbers counting up.
 */
export function parseTitleList(text: string): string[] {
  let lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const numbered = lines.map((l) => /^(\d{1,3})(?:\s*[.、．:)）\-–]\s*|\s+)(\S.*)$/.exec(l))
  if (numbered.length > 1 && numbered.every((m, i) => m && Number(m[1]) === Number(numbered[0]![1]) + i)) lines = numbered.map((m) => m![2])
  const timed = lines.map((l) => /^(.*\S)\s+\d{1,2}(?::\d{2}){1,2}$/.exec(l))
  if (timed.length && timed.every(Boolean)) lines = timed.map((m) => m![1])
  return lines
}
