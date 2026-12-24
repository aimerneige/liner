import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, ApiError } from '../api/client'
import { canRomanize, canTranslate, lineAlignedLRC, promptLanguageName, romanizeLines, translateLines } from './ai'
import { buildLyrics } from './load'

const source = {
  found: true, stored: true, offsetMs: 300, instrumental: false,
  content: '[offset:-100]\n[00:01.123]<00:01.123>Hello <00:02.000>world\n[01:00.4][01:02.12]Again',
  romaji: '[00:01.123]roman',
}
const lyrics = buildLyrics(source)!

describe('AI lyric translation', () => {
  afterEach(() => vi.restoreAllMocks())

  it('translates into a language once, whoever else did, and skips unavailable, borrowed and instrumental lyrics', () => {
    expect(canTranslate(source, lyrics, 'zh-CN')).toBe(true)
    // NetEase's Chinese translation is kept apart from AI's
    const netease = { ...source, translations: [{ lang: 'zh-CN', content: '[00:01.12]你好' }] }
    expect(canTranslate(netease, lyrics, 'zh-CN')).toBe(true)
    const both = { ...source, translations: [...netease.translations, { lang: 'zh-CN', content: '[00:01.12]您好', ai: true }] }
    expect(canTranslate(both, lyrics, 'zh-CN')).toBe(false)
    expect(canTranslate(both, lyrics, 'en')).toBe(true)
    expect(canTranslate(source, lyrics, 'und')).toBe(false)
    expect(canTranslate(source, lyrics, 'not a tag')).toBe(false)
    for (const patch of [{ borrowedFrom: 'voice' }, { instrumental: true }, { found: false }, { content: '' }]) {
      expect(canTranslate({ ...source, ...patch }, lyrics, 'en')).toBe(false)
    }
    // a translation inside the lyric file is of no known language
    const bilingual = { ...source, content: '[00:01]Hello\n[00:01]你好' }
    expect(canTranslate(bilingual, buildLyrics(bilingual), 'en')).toBe(true)
  })

  it('sends only the lines and names the language for the prompt', async () => {
    const spy = vi.spyOn(api, 'translateLines').mockResolvedValue({ lines: ['你好，世界', '再次', '再次'] })
    expect(await translateLines(lyrics, 'zh-CN')).toEqual(['你好，世界', '再次', '再次'])
    expect(spy).toHaveBeenCalledWith({ lines: ['Hello world', 'Again', 'Again'], lang: 'zh-CN', languageName: '简体中文' }, undefined)
    expect(promptLanguageName('pt-BR')).toBe('Brazilian Portuguese')
    spy.mockRejectedValue(new ApiError(422, 'x', 'llmMisaligned'))
    await expect(translateLines(lyrics, 'en', { reply: '[1] A' })).rejects.toThrow()
  })

  it('asks a model in the background, again until it is done', async () => {
    vi.useFakeTimers()
    const spy = vi.spyOn(api, 'translateLines').mockResolvedValue({ job: 'j' })
    const poll = vi.spyOn(api, 'llmJob').mockResolvedValueOnce({ running: true }).mockResolvedValueOnce({ lines: ['a', 'b', 'c'] })
    const texts = translateLines(lyrics, 'en', { batch: 'm' })
    await vi.advanceTimersByTimeAsync(5000)
    vi.useRealTimers()
    expect(await texts).toEqual(['a', 'b', 'c'])
    expect(spy.mock.calls[0][0]).toMatchObject({ model: 'm', background: true })
    expect(poll).toHaveBeenCalledTimes(2)
  })

  it('restores millisecond timing and keeps romanization and word timing', () => {
    const translation = lineAlignedLRC(lyrics, ['你好，世界', '再次', '再次'])
    expect(translation).toBe('[00:01.123]你好，世界\n[01:00.400]再次\n[01:02.120]再次')
    const saved = buildLyrics(source, 0, { lang: 'zh-CN', content: translation, ai: true })!
    expect(saved.hasTranslation).toBe(true)
    expect(saved.lines[0].romanization).toBe('roman')
    expect(saved.lines[0].words).toEqual(lyrics.lines[0].words)
    expect(saved.lines.map((l) => l.translation)).toEqual(['你好，世界', '再次', '再次'])
  })

  it('romanizes only lines in another script, over what the file carries', async () => {
    const song = { ...source, romaji: undefined, format: 'text', content: '青い空\nHello, café' }
    const base = buildLyrics(song, 90)!
    expect(canRomanize(song, base)).toBe(true)
    expect(canRomanize(source, lyrics)).toBe(false)
    vi.spyOn(api, 'romanizeLines').mockResolvedValue({ lines: ['aoi sora', 'Hello, café'] })
    const cells = await romanizeLines(base)
    expect(cells).toEqual(['aoi sora', ''])
    // plain lyrics keep their place when the estimated times change
    const saved = buildLyrics({ ...song, romaji: lineAlignedLRC(base, cells) }, 200)!
    expect(saved.lines.map((l) => l.romanization)).toEqual(['aoi sora', undefined])
    const own = { ...source, romaji: '[00:01.000]new', content: '[00:01]青\n[00:01]blue\n[00:01]old' }
    expect(buildLyrics(own)!.lines[0].romanization).toBe('new')
  })

  it.each(['one\ntwo', '<tt><p begin="2s">one</p><p begin="2s">two</p></tt>'])('aligns plain and simultaneous lines %s', (content) => {
    const original = { ...source, content }
    const translation = lineAlignedLRC(buildLyrics(original, 90)!, ['一', ''])
    const saved = buildLyrics(original, 120, { lang: 'zh-CN', content: translation })!
    expect(saved.lines.map((l) => l.translation)).toEqual(['一', undefined])
  })
})
