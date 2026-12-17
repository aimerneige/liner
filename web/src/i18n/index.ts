import { useCallback } from 'react'
import { create } from 'zustand'
import { de } from './locales/de'
import { en } from './locales/en'
import { es } from './locales/es'
import { fr } from './locales/fr'
import { id } from './locales/id'
import { it } from './locales/it'
import { ja } from './locales/ja'
import { ko } from './locales/ko'
import { pt } from './locales/pt'
import { ru } from './locales/ru'
import { th } from './locales/th'
import { vi } from './locales/vi'
import { zhCN } from './locales/zh-CN'
import { zhHK } from './locales/zh-HK'
import { zhTW } from './locales/zh-TW'
import {
  LOCALE_LIST,
  SUPPORTED_LOCALES,
  type Locale,
  type TranslateFn,
  type TranslationKey,
  type TranslationParams,
  type TranslationSchema,
} from './types'

export { LOCALE_LIST, SUPPORTED_LOCALES }
export type { Locale, LocaleMeta, TranslateFn, TranslationKey, TranslationParams, TranslationSchema } from './types'

export const STORAGE_KEY = 'liner.locale'

export const MESSAGES: Record<Locale, TranslationSchema> = {
  'zh-CN': zhCN,
  'zh-HK': zhHK,
  'zh-TW': zhTW,
  ja,
  ko,
  th,
  vi,
  id,
  en,
  de,
  fr,
  it,
  es,
  pt,
  ru,
}

function flatten(obj: Record<string, unknown>, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k
    if (typeof v === 'string') out[path] = v
    else if (v && typeof v === 'object') flatten(v as Record<string, unknown>, path, out)
  }
  return out
}

const FLAT: Record<Locale, Record<string, string>> = {
  'zh-CN': flatten(zhCN),
  'zh-HK': flatten(zhHK),
  'zh-TW': flatten(zhTW),
  ja: flatten(ja),
  ko: flatten(ko),
  th: flatten(th),
  vi: flatten(vi),
  id: flatten(id),
  en: flatten(en),
  de: flatten(de),
  fr: flatten(fr),
  it: flatten(it),
  es: flatten(es),
  pt: flatten(pt),
  ru: flatten(ru),
}

export function isSupportedLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (SUPPORTED_LOCALES as readonly string[]).includes(value)
}

export function normalizeLocale(tag: string | undefined | null): Locale | null {
  if (!tag) return null
  const lower = tag.trim().toLowerCase().replace(/_/g, '-')
  if (lower === 'yue' || lower.startsWith('yue-')) return 'zh-HK'
  if (lower === 'zh' || lower.startsWith('zh-')) {
    const parts = lower.split('-')
    if (parts.includes('hk') || parts.includes('mo')) return 'zh-HK'
    if (parts.includes('tw') || parts.includes('hant')) return 'zh-TW'
    return 'zh-CN'
  }
  if (lower === 'ja' || lower.startsWith('ja-')) return 'ja'
  if (lower === 'ko' || lower.startsWith('ko-')) return 'ko'
  // 'in' is the code Indonesian had before ISO 639 changed it to 'id'
  if (lower === 'in' || lower.startsWith('in-')) return 'id'
  for (const code of ['th', 'vi', 'id', 'en', 'de', 'fr', 'it', 'es', 'pt', 'ru'] as const) {
    if (lower === code || lower.startsWith(`${code}-`)) return code
  }
  return null
}

export function detectLocale(): Locale {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (isSupportedLocale(saved)) return saved
  } catch {
    /* storage unavailable */
  }
  if (typeof navigator !== 'undefined') {
    const candidates = navigator.languages?.length ? navigator.languages : [navigator.language]
    for (const lang of candidates) {
      const matched = normalizeLocale(lang)
      if (matched) return matched
    }
  }
  return 'zh-CN'
}

function syncDocumentLang(locale: Locale) {
  if (typeof document !== 'undefined') {
    const meta = LOCALE_LIST.find((l) => l.code === locale)
    document.documentElement.lang = meta?.htmlLang ?? locale
  }
}

export function formatMessage(template: string, params?: Record<string, string | number>): string {
  if (!params) return template
  return template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const val = params[key]
    return val === undefined ? match : String(val)
  })
}

export function translateFor<K extends TranslationKey>(
  locale: Locale,
  key: K,
  ...args: TranslationParams<K> extends undefined ? [] : [params: TranslationParams<K>]
): string {
  const table = FLAT[locale] ?? FLAT['zh-CN']
  const raw = table[key] ?? FLAT['zh-CN'][key] ?? key
  return formatMessage(raw, args[0] as Record<string, string | number> | undefined)
}

interface I18nState {
  locale: Locale
  setLocale: (locale: Locale) => void
}

const initialLocale = detectLocale()
syncDocumentLang(initialLocale)

export const useI18nStore = create<I18nState>((set) => ({
  locale: initialLocale,
  setLocale(locale) {
    if (!isSupportedLocale(locale)) return
    try {
      localStorage.setItem(STORAGE_KEY, locale)
    } catch {
      /* storage unavailable */
    }
    syncDocumentLang(locale)
    set({ locale })
  },
}))

/** Imperative translation helper for stores, toasts, and non-React utilities. */
export const t: TranslateFn = ((key: TranslationKey, params?: Record<string, string | number>) => {
  const locale = useI18nStore.getState().locale
  const table = FLAT[locale] ?? FLAT['zh-CN']
  const raw = table[key] ?? FLAT['zh-CN'][key] ?? key
  return formatMessage(raw, params)
}) as TranslateFn

/**
 * The interface's wording for an error the server named by its code, or
 * undefined when the code has none (the server's own message is then shown).
 */
export function serverErrorMessage(code: string | undefined): string | undefined {
  if (!code) return undefined
  const key = `common.errors.${code}`
  const locale = useI18nStore.getState().locale
  return FLAT[locale]?.[key] ?? FLAT['zh-CN'][key]
}

/** Reactive translation hook for React components. */
export function useT(): TranslateFn {
  const locale = useI18nStore((s) => s.locale)
  return useCallback(
    ((key: TranslationKey, params?: Record<string, string | number>) => {
      const table = FLAT[locale] ?? FLAT['zh-CN']
      const raw = table[key] ?? FLAT['zh-CN'][key] ?? key
      return formatMessage(raw, params)
    }) as TranslateFn,
    [locale],
  )
}

/** Reactive hook returning current locale, setter, and translate function. */
export function useI18n() {
  const locale = useI18nStore((s) => s.locale)
  const setLocale = useI18nStore((s) => s.setLocale)
  const translate = useT()
  return { locale, setLocale, t: translate }
}
