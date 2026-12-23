import type { LyricTranslation } from '../api/client'
import { LOCALE_LIST, t } from '../i18n'

/** a translation whose language nobody gave */
export const UNKNOWN_LANG = 'und'

/**
 * The languages a translation can be added, AI-translated or shown in: the
 * interface languages. A translation already in another language (one a
 * provider sent) keeps it and is still shown.
 */
export const TRANSLATION_LANGS: readonly string[] = LOCALE_LIST.map((l) => l.code)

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

type TrId = Pick<LyricTranslation, 'lang' | 'ai'>

/** tells a song's translations apart: a language can have one by people and one by AI */
export const translationKey = (tr: TrId) => tr.lang + (tr.ai ? '/ai' : '')

/** the translation's language, and that it is AI's */
export const translationName = (tr: TrId, locale: string) =>
  langName(tr.lang, locale) + (tr.ai ? ` · ${t('lyrics.ai.title')}` : '')

/** choices for a dropdown that switches between a song's translations */
export const translationOptions = (list: readonly TrId[], locale: string) =>
  list.map((tr) => ({ value: translationKey(tr), label: translationName(tr, locale) }))

/** the preference that shows `tr`: AI is only named where people translated into the language too */
export const translationPrefOf = (tr: TrId, list: readonly TrId[]) =>
  tr.ai && list.some((x) => x.lang === tr.lang && !x.ai) ? translationKey(tr) : tr.lang

/** a translation preference ("en", or "en/ai" for AI's) as the translation it asks for */
export const parseTranslationPref = (pref: string): TrId =>
  pref.endsWith('/ai') ? { lang: pref.slice(0, -3), ai: true } : { lang: pref }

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
 * else any (a translation in another language still beats none). Of a
 * language's two, people's comes before AI's unless AI's was chosen.
 */
export function pickTranslation(list: readonly LyricTranslation[] | undefined, pref: string, locale: string) {
  if (!list?.length) return undefined
  const own: TrId = { lang: locale }
  for (const want of pref && pref !== 'auto' ? [parseTranslationPref(pref), own] : [own]) {
    let best: LyricTranslation | undefined
    let score = 0
    for (const tr of list) {
      const match = langMatch(tr.lang, want.lang)
      const s = match && match * 2 + (!!tr.ai === !!want.ai ? 1 : 0)
      if (s > score) [best, score] = [tr, s]
    }
    if (best) return best
  }
  return list.find((tr) => tr.lang !== UNKNOWN_LANG) ?? list[0]
}
