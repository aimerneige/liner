import type { LyricTranslation } from '../api/client'
import { LOCALE_LIST, t } from '../i18n'

/** a translation whose language nobody gave */
export const UNKNOWN_LANG = 'und'

/** offered first when picking a translation's language; any other tag works too */
export const COMMON_LANGS: readonly string[] = [
  'zh-CN', 'zh-TW', 'zh-HK', 'en', 'ja', 'ko', 'vi', 'de', 'fr', 'it', 'es',
  'pt-BR', 'ru', 'th', 'id', 'ms', 'tl', 'ar', 'tr', 'pl', 'nl', 'uk', 'yue',
]

/** a BCP 47 tag in its usual case, as the server stores it; '' if it is none */
export function normalizeLang(tag: string): string {
  const s = tag.trim().replace(/_/g, '-')
  if (s.length > 35 || !/^[A-Za-z]{2,3}(-[A-Za-z0-9]{1,8})*$/.test(s)) return ''
  return s.split('-').map((p, i) => {
    if (i === 0) return p.toLowerCase()
    if (/^[A-Za-z]{2}$/.test(p)) return p.toUpperCase()
    if (/^[A-Za-z]{4}$/.test(p)) return p[0].toUpperCase() + p.slice(1).toLowerCase()
    return p.toLowerCase()
  }).join('-')
}

const names = new Map<string, Intl.DisplayNames | null>()

/** the language's name in the interface language */
export function langName(tag: string, locale: string): string {
  if (tag === UNKNOWN_LANG) return t('lyrics.translations.unknown')
  let dn = names.get(locale)
  if (dn === undefined) {
    try {
      dn = new Intl.DisplayNames([locale], { type: 'language' })
    } catch {
      dn = null
    }
    names.set(locale, dn)
  }
  try {
    const name = dn?.of(tag)
    if (name && name !== tag) return name
  } catch { /* not a tag Intl knows */ }
  return LOCALE_LIST.find((l) => l.code === tag)?.label ?? tag
}

/** the language's English name, for prompts */
export const englishName = (tag: string) => langName(tag, 'en')

// Chinese is written in two scripts; the region usually says which.
function script(tag: string) {
  const [lang, ...rest] = tag.split('-')
  if (lang !== 'zh') return ''
  return rest.some((p) => /^(Hant|TW|HK|MO)$/.test(p)) ? 'Hant' : 'Hans'
}

/** how well a translation in `have` serves a reader of `want`: 0 not at all */
export function langMatch(have: string, want: string) {
  if (have === want) return 3
  if (have.split('-')[0] !== want.split('-')[0]) return 0
  return script(have) === script(want) ? 2 : 1
}

/**
 * The translation to show: the preferred language, else the interface's,
 * else any (a translation in another language still beats none).
 */
export function pickTranslation(list: readonly LyricTranslation[] | undefined, pref: string, locale: string) {
  if (!list?.length) return undefined
  for (const want of pref && pref !== 'auto' ? [pref, locale] : [locale]) {
    let best: LyricTranslation | undefined
    let score = 0
    for (const tr of list) {
      const s = langMatch(tr.lang, want)
      if (s > score) [best, score] = [tr, s]
    }
    if (best) return best
  }
  return list.find((tr) => tr.lang !== UNKNOWN_LANG) ?? list[0]
}
