import { beforeEach, describe, expect, it } from 'vitest'
import {
  LOCALE_LIST,
  MESSAGES,
  STORAGE_KEY,
  SUPPORTED_LOCALES,
  formatMessage,
  normalizeLocale,
  serverErrorMessage,
  t,
  translateFor,
  useI18nStore,
} from './index'

function flattenEntries(obj: Record<string, unknown>, prefix = ''): [string, string][] {
  const entries: [string, string][] = []
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k
    if (typeof v === 'string') entries.push([path, v])
    else if (v && typeof v === 'object') entries.push(...flattenEntries(v as Record<string, unknown>, path))
  }
  return entries
}

function extractPlaceholders(text: string): string[] {
  const names = new Set<string>()
  for (const match of text.matchAll(/\{(\w+)\}/g)) {
    names.add(match[1])
  }
  return [...names].sort()
}

describe('i18n dictionaries integrity', () => {
  const canonical = new Map(flattenEntries(MESSAGES['zh-CN']))

  it('has metadata for every supported locale', () => {
    expect(LOCALE_LIST.map((l) => l.code)).toEqual([...SUPPORTED_LOCALES])
  })

  for (const locale of SUPPORTED_LOCALES) {
    it(`has identical keys, non-empty values, and matching placeholders for ${locale}`, () => {
      const entries = flattenEntries(MESSAGES[locale])
      const map = new Map(entries)

      expect([...map.keys()].sort()).toEqual([...canonical.keys()].sort())

      for (const [key, value] of entries) {
        expect(value.trim(), `${locale}:${key} should not be empty`).not.toBe('')
        const expectedParams = extractPlaceholders(canonical.get(key)!)
        const actualParams = extractPlaceholders(value)
        expect(actualParams, `placeholder mismatch for ${locale}:${key}`).toEqual(expectedParams)
      }
    })
  }
})

describe('i18n runtime behavior', () => {
  beforeEach(() => {
    localStorage.clear()
    useI18nStore.getState().setLocale('zh-CN')
  })

  it('normalizes browser language tags to supported locales', () => {
    expect(normalizeLocale('zh-CN')).toBe('zh-CN')
    expect(normalizeLocale('zh-Hans-SG')).toBe('zh-CN')
    expect(normalizeLocale('zh-SG')).toBe('zh-CN')
    expect(normalizeLocale('zh')).toBe('zh-CN')
    expect(normalizeLocale('zh-HK')).toBe('zh-HK')
    expect(normalizeLocale('zh-MO')).toBe('zh-HK')
    expect(normalizeLocale('zh-Hant-HK')).toBe('zh-HK')
    expect(normalizeLocale('yue-HK')).toBe('zh-HK')
    expect(normalizeLocale('zh-TW')).toBe('zh-TW')
    expect(normalizeLocale('zh-Hant-TW')).toBe('zh-TW')
    expect(normalizeLocale('zh-Hant')).toBe('zh-TW')
    expect(normalizeLocale('ja-JP')).toBe('ja')
    expect(normalizeLocale('ko')).toBe('ko')
    expect(normalizeLocale('ko-KR')).toBe('ko')
    expect(normalizeLocale('vi')).toBe('vi')
    expect(normalizeLocale('vi-VN')).toBe('vi')
    expect(normalizeLocale('en-US')).toBe('en')
    expect(normalizeLocale('de-DE')).toBe('de')
    expect(normalizeLocale('de-AT')).toBe('de')
    expect(normalizeLocale('fr-FR')).toBe('fr')
    expect(normalizeLocale('fr-CA')).toBe('fr')
    expect(normalizeLocale('it')).toBe('it')
    expect(normalizeLocale('it-CH')).toBe('it')
    expect(normalizeLocale('es-ES')).toBe('es')
    expect(normalizeLocale('es-419')).toBe('es')
    expect(normalizeLocale('pt-BR')).toBe('pt')
    expect(normalizeLocale('pt-PT')).toBe('pt')
    expect(normalizeLocale('ru')).toBe('ru')
    expect(normalizeLocale('ru-RU')).toBe('ru')
    expect(normalizeLocale('th-TH')).toBe('th')
    expect(normalizeLocale('id')).toBe('id')
    expect(normalizeLocale('id-ID')).toBe('id')
    expect(normalizeLocale('in-ID')).toBe('id')
    expect(normalizeLocale('ms-MY')).toBeNull()
    expect(normalizeLocale(undefined)).toBeNull()
  })

  it('formats placeholders safely', () => {
    expect(formatMessage('Hello {name}, {count} items', { name: 'Liner', count: 3 })).toBe('Hello Liner, 3 items')
    expect(formatMessage('Price: {val}', { val: '$100' })).toBe('Price: $100')
    expect(formatMessage('Unchanged {missing}', {})).toBe('Unchanged {missing}')
  })

  it('translates across all supported locales with parameters', () => {
    expect(translateFor('zh-CN', 'library.cabinet.count', { count: 12 })).toBe('12 张唱片')
    expect(translateFor('zh-HK', 'library.cabinet.count', { count: 12 })).toContain('12')
    expect(translateFor('zh-TW', 'library.cabinet.count', { count: 12 })).toContain('12')
    expect(translateFor('ja', 'library.cabinet.count', { count: 12 })).toBe('12 枚のアルバム')
    expect(translateFor('ko', 'library.cabinet.count', { count: 12 })).toContain('12')
    expect(translateFor('vi', 'library.cabinet.count', { count: 12 })).toContain('12')
    expect(translateFor('en', 'library.cabinet.count', { count: 12 })).toBe('12 albums')
    expect(translateFor('de', 'library.cabinet.count', { count: 12 })).toBe('12 Alben')
    expect(translateFor('fr', 'library.cabinet.count', { count: 12 })).toBe('12 albums')
    expect(translateFor('it', 'library.cabinet.count', { count: 12 })).toBe('12 album')
    expect(translateFor('es', 'library.cabinet.count', { count: 12 })).toBe('12 álbumes')
    expect(translateFor('pt', 'library.cabinet.count', { count: 12 })).toBe('12 álbuns')
    expect(translateFor('ru', 'library.cabinet.count', { count: 12 })).toBe('Альбомов: 12')
    expect(translateFor('th', 'library.cabinet.count', { count: 12 })).toBe('12 อัลบั้ม')
    expect(translateFor('id', 'library.cabinet.count', { count: 12 })).toBe('12 album')
  })

  it('words server errors by their code, and leaves unknown codes to the server', () => {
    useI18nStore.getState().setLocale('en')
    expect(serverErrorMessage('readOnly')).toBe('This account is read-only')
    expect(serverErrorMessage('unreachable')).toBeUndefined()
    expect(serverErrorMessage(undefined)).toBeUndefined()
  })

  it('switches locale reactively, persists to localStorage, and updates html lang', () => {
    for (const item of LOCALE_LIST) {
      useI18nStore.getState().setLocale(item.code)
      expect(t('common.nav.cabinet').trim()).not.toBe('')
      expect(localStorage.getItem(STORAGE_KEY)).toBe(item.code)
      expect(document.documentElement.lang).toBe(item.htmlLang)
    }
  })
})
