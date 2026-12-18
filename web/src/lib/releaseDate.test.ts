import { describe, expect, it } from 'vitest'
import { SUPPORTED_LOCALES } from '../i18n'
import { fmtReleaseDate, tellsMore } from './releaseDate'

describe('release dates', () => {
  it('shows as much as is known', () => {
    expect(fmtReleaseDate(undefined, 'en')).toBe('')
    expect(fmtReleaseDate('2019', 'en')).toBe('2019')
    expect(fmtReleaseDate('2019-06', 'en')).toBe('June 2019')
    expect(fmtReleaseDate('2019-06-19', 'en')).toBe('June 19, 2019')
    expect(fmtReleaseDate('2019-06-19', 'zh-CN')).toBe('2019年6月19日')
    expect(fmtReleaseDate('2019-06', 'ja')).toBe('2019年6月')
  })

  it.each(SUPPORTED_LOCALES)('keeps the year and day in %s', (locale) => {
    // neither the Buddhist calendar nor the day before
    expect(fmtReleaseDate('2019-01-01', locale)).toMatch(/2019/)
    expect(fmtReleaseDate('2019-01-01', locale)).not.toMatch(/31/)
  })

  it('offers only a date that adds something', () => {
    expect(tellsMore('2019', '2019-06-19')).toBe(true)
    expect(tellsMore(undefined, '2019')).toBe(true)
    expect(tellsMore('2020-01', '2019')).toBe(true)
    expect(tellsMore('2019-06-19', '2019')).toBe(false)
    expect(tellsMore('2019-06-19', '2019-06-19')).toBe(false)
    expect(tellsMore('2019', undefined)).toBe(false)
  })
})
