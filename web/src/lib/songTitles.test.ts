import { describe, expect, it } from 'vitest'
import { allTitles, nativeTitle, parseTitleList, sameNames, secondTitle, tidyNames } from './songTitles'

const song = (title: string, titles?: Record<string, string>, titleLang?: string, originalTitle?: string) => ({ title, titles, titleLang, originalTitle })
const flower = { ja: '花の塔', en: 'Tower of Flower', 'ja-Latn': 'Hana no Tou' }

describe('secondTitle', () => {
  it('prefers the interface language, then the file in other letters, then English', () => {
    expect(secondTitle(song('花の塔', { ...flower, 'zh-CN': '花之塔' }, 'ja'), 'auto', 'zh-CN')).toBe('花之塔')
    expect(secondTitle(song('花の塔', flower, 'ja'), 'auto', 'zh-CN')).toBe('Tower of Flower')
    expect(secondTitle(song('花の塔', flower, 'ja', 'Hana no Tou'), 'auto', 'de')).toBe('Hana no Tou')
    expect(secondTitle(song('Tower of Flower', { en: 'Tower of Flower' }, 'en', '花の塔'), 'auto', 'en')).toBe('花の塔')
    expect(secondTitle(song('花の塔', { 'ja-Latn': 'Hana no Tou' }), 'auto', 'ja')).toBe('Hana no Tou')
  })
  it('does not repeat a file title that was only tidied up', () => {
    expect(secondTitle(song('nexus', { und: 'nexus' }, 'und', '01. nexus '), 'auto', 'zh-CN')).toBeUndefined()
    expect(secondTitle(song('Dawn Dance', { ja: 'DAWN DANCE', en: 'Dawn Dance' }, 'en'), 'auto', 'ja')).toBeUndefined()
    expect(secondTitle(song('One'), 'auto', 'ja')).toBeUndefined()
    expect(secondTitle(song('さくら', { ja: 'さくら', en: 'Cherry' }, 'ja', '桜'), 'auto', 'zh-CN')).toBe('Cherry')
    expect(secondTitle(song('樱花', { 'zh-CN': '樱花' }, 'zh-CN', 'さくら'), 'auto', 'zh-CN')).toBe('さくら')
  })
  it('shows the language asked for, or nothing', () => {
    expect(secondTitle(song('花の塔', flower, 'ja'), 'ja-Latn', 'zh-CN')).toBe('Hana no Tou')
    expect(secondTitle(song('Tower of Flower', { 'ja-Latn': 'Hana no Tou', en: 'Tower of Flower' }, 'en'), 'ja', 'zh-CN')).toBeUndefined()
    expect(secondTitle(song('花の塔', flower, 'ja'), 'ko', 'zh-CN')).toBeUndefined()
    expect(secondTitle(song('花の塔', flower, 'ja'), 'off', 'en')).toBeUndefined()
  })
})

it('nativeTitle does not depend on the language shown', () => {
  for (const [title, lang] of [['Tower of Flower', 'en'], ['Hana no Tou', 'ja-Latn'], ['花の塔', 'ja']]) {
    expect(nativeTitle(song(title, { 'zh-CN': '花之塔', ...flower }, lang, 'Hana no Tou (file)'))).toBe('花の塔')
  }
  expect(nativeTitle(song('花之塔', { 'zh-CN': '花之塔' }, 'zh-CN', '花の塔'))).toBe('花の塔')
  expect(nativeTitle(song('Yesterday'))).toBe('Yesterday')
  expect(allTitles(song('A', { en: 'A', ja: 'あ' }, 'en', 'a.'))).toEqual(['a.', 'A', 'あ'])
})

it('tidyNames drops what need not be saved', () => {
  expect(tidyNames({ main: 'und', titles: { und: ' One ', en: ' ', ja: ' いち ' } }, 'One')).toEqual({ main: '', titles: { ja: 'いち' } })
  expect(sameNames(tidyNames({ main: 'en', titles: { ja: 'b', en: 'a' } }, 'x'), tidyNames({ main: 'en', titles: { en: 'a', ja: 'b' } }, 'x'))).toBe(true)
  const saved = { main: 'en', titles: { en: 'a', ja: 'b' } }
  expect(sameNames(saved, { ...saved, main: 'ja' })).toBe(false)
  expect(sameNames(saved, { ...saved, titles: { en: 'a', ja: 'c' } })).toBe(false)
})

it('parseTitleList reads copied tracklists', () => {
  expect(parseTitleList('01\t花の塔\t4:13\r\n02\t10 miles\t1:02:03\n')).toEqual(['花の塔', '10 miles'])
  expect(parseTitleList('1. One\n2. Two')).toEqual(['One', 'Two'])
  expect(parseTitleList('99 Luftballons\n7 Seconds')).toEqual(['99 Luftballons', '7 Seconds'])
  expect(parseTitleList('One\n\nTwo 3:00')).toEqual(['One', 'Two 3:00'])
})
