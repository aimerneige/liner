import { describe, expect, it } from 'vitest'
import { SUPPORTED_LOCALES } from '../i18n'
import { albumDates, fmtReleaseDate, tellsMore } from './releaseDate'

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

  it('says both when the edition is not of the first year', () => {
    const line = (year?: number, releaseDate?: string) => albumDates({ year, releaseDate }, 'en', (d) => `released ${d}`)
    expect(line()).toBe('')
    expect(line(1990)).toBe('1990')
    expect(line(2019, '2019-06-19')).toBe('June 19, 2019')
    expect(line(2019, '2019')).toBe('2019')
    expect(line(1990, '2020-06')).toBe('1990 · released June 2020')
    expect(line(1990, '2020')).toBe('1990 · released 2020')
  })

  it('offers only a date that adds something', () => {
    expect(tellsMore({ year: 2019 }, '2019-06-19')).toBe(true)
    expect(tellsMore({}, '2019')).toBe(true)
    expect(tellsMore({ year: 1990 }, '2019')).toBe(true)
    expect(tellsMore({ releaseDate: '2020-01' }, '2019')).toBe(true)
    expect(tellsMore({ year: 2019 }, '2019')).toBe(false)
    // the edition is compared, not the first year
    expect(tellsMore({ year: 1990, releaseDate: '2019-06-19' }, '2019')).toBe(false)
    expect(tellsMore({ releaseDate: '2019-06-19' }, '2019-06-19')).toBe(false)
    expect(tellsMore({ year: 2019 }, undefined)).toBe(false)
  })
})
