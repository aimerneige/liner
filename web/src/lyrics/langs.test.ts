import { describe, expect, it } from 'vitest'
import { langMatch, normalizeLang, pickTranslation } from './langs'

const tr = (lang: string) => ({ lang, content: lang })

describe('translation languages', () => {
  it('normalizes tags like the server', () => {
    expect(normalizeLang('zh_hant_tw')).toBe('zh-Hant-TW')
    expect(normalizeLang('EN')).toBe('en')
    expect(normalizeLang('en us')).toBe('')
  })

  it('matches Chinese by script', () => {
    expect(langMatch('zh-HK', 'zh-TW')).toBe(2)
    expect(langMatch('zh-CN', 'zh-TW')).toBe(1)
    expect(langMatch('en-GB', 'en')).toBe(2)
    expect(langMatch('ja', 'en')).toBe(0)
  })

  it('picks the chosen language, else the interface one, else any', () => {
    const list = [tr('en'), tr('ja'), tr('zh-CN')]
    expect(pickTranslation(list, 'ja', 'en')?.lang).toBe('ja')
    expect(pickTranslation(list, 'auto', 'zh-TW')?.lang).toBe('zh-CN')
    expect(pickTranslation(list, 'ko', 'en')?.lang).toBe('en')
    expect(pickTranslation([tr('und'), tr('zh-CN')], 'auto', 'en')?.lang).toBe('zh-CN')
    expect(pickTranslation([], 'auto', 'en')).toBeUndefined()
  })
})
