import type { zhCN } from './locales/zh-CN'

export const SUPPORTED_LOCALES = ['zh-CN', 'zh-HK', 'zh-TW', 'ja', 'ko', 'th', 'vi', 'id', 'en', 'de', 'fr', 'it', 'es', 'pt', 'ru'] as const

export type Locale = (typeof SUPPORTED_LOCALES)[number]

export interface LocaleMeta {
  code: Locale
  label: string
  shortLabel: string
  htmlLang: string
}

export const LOCALE_LIST: readonly LocaleMeta[] = [
  { code: 'zh-CN', label: '简体中文', shortLabel: '简', htmlLang: 'zh-CN' },
  { code: 'zh-HK', label: '繁體中文（香港）', shortLabel: '港', htmlLang: 'zh-HK' },
  { code: 'zh-TW', label: '繁體中文（台灣）', shortLabel: '台', htmlLang: 'zh-TW' },
  { code: 'ja', label: '日本語', shortLabel: '日', htmlLang: 'ja' },
  { code: 'ko', label: '한국어', shortLabel: '한', htmlLang: 'ko' },
  { code: 'th', label: 'ไทย', shortLabel: 'TH', htmlLang: 'th' },
  { code: 'vi', label: 'Tiếng Việt', shortLabel: 'VI', htmlLang: 'vi' },
  { code: 'id', label: 'Bahasa Indonesia', shortLabel: 'ID', htmlLang: 'id' },
  { code: 'en', label: 'English', shortLabel: 'EN', htmlLang: 'en' },
  { code: 'de', label: 'Deutsch', shortLabel: 'DE', htmlLang: 'de' },
  { code: 'fr', label: 'Français', shortLabel: 'FR', htmlLang: 'fr' },
  { code: 'it', label: 'Italiano', shortLabel: 'IT', htmlLang: 'it' },
  { code: 'es', label: 'Español', shortLabel: 'ES', htmlLang: 'es' },
  { code: 'pt', label: 'Português', shortLabel: 'PT', htmlLang: 'pt' },
  { code: 'ru', label: 'Русский', shortLabel: 'RU', htmlLang: 'ru' },
] as const

export type DeepStringRecord<T> = {
  readonly [K in keyof T]: T[K] extends string ? string : DeepStringRecord<T[K]>
}

export type TranslationSchema = DeepStringRecord<typeof zhCN>

type Join<K, P> = K extends string | number ? (P extends string | number ? `${K}.${P}` : never) : never

type FlattenKeys<T> = {
  [K in keyof T & string]: T[K] extends string ? K : Join<K, FlattenKeys<T[K]>>
}[keyof T & string]

export type TranslationKey = FlattenKeys<typeof zhCN>

type ExtractPlaceholders<S extends string> = S extends `${string}{${infer Param}}${infer Rest}`
  ? Param | ExtractPlaceholders<Rest>
  : never

type ValueAtPath<T, P extends string> = P extends `${infer Head}.${infer Tail}`
  ? Head extends keyof T
    ? ValueAtPath<T[Head], Tail>
    : never
  : P extends keyof T
    ? T[P]
    : never

export type TranslationParams<K extends TranslationKey> =
  ExtractPlaceholders<ValueAtPath<typeof zhCN, K> & string> extends never
    ? undefined
    : Record<ExtractPlaceholders<ValueAtPath<typeof zhCN, K> & string>, string | number>

export type TranslateFn = <K extends TranslationKey>(
  key: K,
  ...args: TranslationParams<K> extends undefined ? [] : [params: TranslationParams<K>]
) => string
