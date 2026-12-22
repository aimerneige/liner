import { SUPPORTED_LOCALES, type Locale } from './types'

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
