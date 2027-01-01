import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, ApiError, type LyricsPayload } from '../api/client'
import { t } from '../i18n'
import { useUI } from '../store/ui'
import { buildLyrics } from './load'
import { romanizeSong, translateSong } from './translate'

const source = { found: true, stored: true, instrumental: false, content: '[00:01.00]Hello\n[00:02.00]Again' } as LyricsPayload
const lyrics = buildLyrics(source)!
const translate = () => translateSong('s', source, lyrics, 'zh-CN')
const user = (canEdit: boolean) => useUI.setState({ me: { username: 'ann', isAdmin: false, canEdit, netease: false, connected: true, version: '1.0.0' } })

beforeEach(() => user(true))
afterEach(() => {
  useUI.setState({ me: undefined })
  vi.restoreAllMocks()
})

it('saves the translation line for line, and works on a song once at a time', async () => {
  const ask = vi.spyOn(api, 'translateLines').mockResolvedValue({ lines: ['你好', '再来'] })
  const save = vi.spyOn(api, 'addAITranslation').mockResolvedValue(source)
  const first = translate()
  expect(await translate()).toBeUndefined()
  expect(await first).toBe(source)
  expect(ask).toHaveBeenCalledTimes(1)
  expect(save).toHaveBeenCalledWith('s', 'zh-CN', source, '[00:01.000]你好\n[00:02.000]再来')
  user(false)
  expect(await translate()).toBeUndefined()
  expect(ask).toHaveBeenCalledTimes(1)
})

it('romanizes a song that has no romanization', async () => {
  const song = { ...source, content: '[00:01.00]青\n[00:02.00]Again' }
  vi.spyOn(api, 'romanizeLines').mockResolvedValue({ lines: ['ao', 'Again'] })
  const save = vi.spyOn(api, 'addAIRomaji').mockResolvedValue(song)
  expect(await romanizeSong('s', song, buildLyrics(song)!)).toBe(song)
  expect(save).toHaveBeenCalledWith('s', song, '[00:01.000]ao\n[00:02.000]')
  const done = { ...song, romaji: '[00:01.000]ao' }
  expect(await romanizeSong('s', done, buildLyrics(done)!)).toBeUndefined()
  expect(await romanizeSong('s', source, lyrics)).toBeUndefined()
  expect(save).toHaveBeenCalledTimes(1)
})

it('explains a conflict and can be tried again after an error', async () => {
  vi.spyOn(api, 'translateLines').mockResolvedValue({ lines: ['你好', '再来'] })
  const save = vi.spyOn(api, 'addAITranslation').mockRejectedValue(new ApiError(409, 'changed', 'lyricsChanged'))
  await expect(translate()).rejects.toThrow(t('lyrics.ai.conflict'))
  save.mockRejectedValue(new Error('offline'))
  await expect(translate()).rejects.toThrow('offline')
  expect(save).toHaveBeenCalledTimes(2)
})
