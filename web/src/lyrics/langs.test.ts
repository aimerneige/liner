import { describe, expect, it } from 'vitest'
import { langMatch, normalizeLang, pickTranslation, translationPrefOf } from './langs'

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

  it("shows people's translation before AI's, unless AI's was chosen", () => {
    const people = tr('zh-CN')
    const ai = { ...tr('zh-CN'), ai: true }
    const en = { ...tr('en'), ai: true }
    const list = [en, people, ai]
    expect(pickTranslation(list, 'auto', 'zh-CN')).toBe(people)
    expect(pickTranslation([ai, people], 'zh-CN', 'en')).toBe(people)
    expect(pickTranslation(list, 'zh-CN/ai', 'en')).toBe(ai)
    // the closest language first, and either kind where only one exists
    expect(pickTranslation([tr('zh-TW'), ai], 'auto', 'zh-CN')).toBe(ai)
    expect(pickTranslation([people], 'zh-CN/ai', 'en')).toBe(people)
    expect(list.map((x) => translationPrefOf(x, list))).toEqual(['en', 'zh-CN', 'zh-CN/ai'])
    for (const x of list) expect(pickTranslation(list, translationPrefOf(x, list), 'en')).toBe(x)
  })
})
