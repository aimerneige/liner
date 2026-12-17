import { afterEach, describe, expect, it, vi } from 'vitest'
import { configKey, canTranslate, readConfig, requestTranslation, translationPrompt, translationResult, validEndpoint } from './ai'
import { buildLyrics } from './load'

const source = {
  found: true, stored: true, offsetMs: 300, instrumental: false,
  content: '[offset:-100]\n[00:01.123]<00:01.123>Hello <00:02.000>world\n[01:00.4][01:02.12]Again',
  romaji: '[00:01.123]roman',
}
const lyrics = buildLyrics(source)!
const result = '[1] 你好，世界\n[2] 再次\n[3] 再次'
const config = { endpoint: 'https://llm.invalid/v1/chat/completions', model: 'example', token: 'test-token', target: 'zh-CN' as const, auto: true }

describe('AI lyric translation', () => {
  afterEach(() => {
    localStorage.clear()
    vi.unstubAllGlobals()
  })

  it('translates into each language once, and skips unavailable, borrowed and instrumental lyrics', () => {
    expect(canTranslate(source, lyrics, 'zh-CN')).toBe(true)
    // a NetEase Chinese translation leaves English open
    const netease = { ...source, translations: [{ lang: 'zh-CN', content: '[00:01.12]你好' }] }
    expect(canTranslate(netease, lyrics, 'zh-CN')).toBe(false)
    expect(canTranslate(netease, lyrics, 'en')).toBe(true)
    expect(canTranslate(source, lyrics, 'und')).toBe(false)
    expect(canTranslate(source, lyrics, 'not a tag')).toBe(false)
    for (const patch of [{ borrowedFrom: 'voice' }, { instrumental: true }, { found: false }, { content: '' }]) {
      expect(canTranslate({ ...source, ...patch }, lyrics, 'en')).toBe(false)
    }
    // a translation inside the lyric file is of no known language
    const bilingual = { ...source, content: '[00:01]Hello\n[00:01]你好' }
    expect(canTranslate(bilingual, buildLyrics(bilingual), 'en')).toBe(true)
  })

  it('omits metadata, retains repeats and restores millisecond timing and original offsets', () => {
    const prompt = translationPrompt(lyrics, 'zh-CN')
    expect(prompt).toContain('简体中文')
    expect(translationPrompt(lyrics, 'pt-BR')).toContain('into Brazilian Portuguese (pt-BR)')
    expect(prompt).toContain('[1] Hello world\n[2] Again\n[3] Again')
    expect(prompt).not.toMatch(/00:|offset|roman/)
    const translation = translationResult(lyrics, '```text\r\n' + result + '\n```')
    expect(translation).toBe('[00:01.123]你好，世界\n[01:00.400]再次\n[01:02.120]再次')
    const saved = buildLyrics(source, 0, { lang: 'zh-CN', content: translation, ai: true })!
    expect(saved.hasTranslation).toBe(true)
    expect(saved.lines[0].romanization).toBe('roman')
    expect(saved.lines[0].words).toEqual(lyrics.lines[0].words)
    expect(saved.lines.map((l) => l.translation)).toEqual(['你好，世界', '再次', '再次'])
  })

  it.each(['', '[1] A\n[3] C', '[1] A\n[1] B\n[3] C', '[2] B\n[1] A\n[3] C', '[1] A\n[2] B\n[3] ',
    result + '\nextra', '[1] [00:01]A\n[2] B\n[3] C'])('rejects misaligned results %s', (reply) => {
    expect(() => translationResult(lyrics, reply)).toThrow()
  })

  it.each(['one\ntwo', '<tt><p begin="2s">one</p><p begin="2s">two</p></tt>'])('aligns plain and simultaneous lines %s', (content) => {
    const original = { ...source, content }
    const translation = translationResult(buildLyrics(original, 90)!, '[1] 一\n[2] 二')
    const saved = buildLyrics(original, 120, { lang: 'zh-CN', content: translation, ai: true })!
    expect(saved.lines.map((l) => l.translation)).toEqual(['一', '二'])
  })

  it('keeps browser settings scoped by user and defaults to manual operation', () => {
    localStorage.setItem(configKey('alice'), JSON.stringify(config))
    expect(readConfig('alice', 'en')).toEqual(config)
    expect(readConfig('bob', 'en')).toMatchObject({ auto: false, token: '', target: 'en' })
    localStorage.setItem(configKey('alice'), '{')
    expect(readConfig('alice', 'en').token).toBe('')
  })

  it('never sends tokens to Liner or remote HTTP and disables redirects and cookies', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: result } }] })))
    vi.stubGlobal('fetch', fetch)
    const { signal } = new AbortController()
    for (const endpoint of [location.origin + '/api', '/api', 'https://user:pass@example.org', 'http://api.invalid/', 'data:text/plain,abc']) {
      await expect(requestTranslation({ ...config, endpoint }, lyrics, signal)).rejects.toThrow()
    }
    expect(fetch).not.toHaveBeenCalled()
    expect(validEndpoint('http://127.0.0.1:11434/v1/chat/completions')).toBe(true)
    expect(await requestTranslation(config, lyrics, signal)).toEqual(translationResult(lyrics, result))
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe(config.endpoint)
    expect(init).toMatchObject({ method: 'POST', redirect: 'error', credentials: 'omit', headers: { Authorization: 'Bearer test-token' } })
    expect(init.body).not.toContain(config.token)
    expect(JSON.parse(init.body).messages[0].content).toBe(translationPrompt(lyrics, config.target))
  })

  it('does not expose provider errors or reflected keys', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(new Response(config.token, { status: 403 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ choices: [{ message: { content: result + config.token } }] }))))
    const { signal } = new AbortController()
    await expect(requestTranslation(config, lyrics, signal)).rejects.toThrow('HTTP 403')
    await expect(requestTranslation(config, lyrics, signal)).rejects.toThrow()
  })
})
