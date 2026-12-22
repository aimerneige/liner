import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, type Song } from '../api/client'
import { usePlayer } from '../store/player'
import { useUI } from '../store/ui'
import { markSongKind, syncSongKinds } from './songKind'
import { markSongLanguage } from './songLanguage'

const queue = () => usePlayer.getState().queue
const reload = vi.fn(async () => {})
const original = usePlayer.getState().reloadLyrics

beforeEach(() => {
  usePlayer.setState({ queue: ['a', 'b'].map((id) => ({ id, title: id, hasLyrics: true }) as Song), index: 0, reloadLyrics: reload })
})
afterEach(() => {
  usePlayer.setState({ queue: [], index: -1, reloadLyrics: original })
  useUI.setState({ toasts: [] })
  reload.mockClear()
  vi.restoreAllMocks()
})

it('marks a song in the queue too, and reloads the lyrics of the current one only', async () => {
  const save = vi.spyOn(api, 'setSongKind').mockResolvedValue({ songId: '', kind: '' })
  expect(await markSongKind({ id: 'b' }, 'instrumental')).toBe(true)
  expect(save).toHaveBeenCalledWith('b', 'instrumental')
  expect(queue()[1]).toMatchObject({ kind: 'instrumental', hasLyrics: false })
  expect(reload).not.toHaveBeenCalled()
  await markSongKind({ id: 'a' }, 'accompaniment')
  expect(reload).toHaveBeenCalledTimes(1)
  await markSongKind({ id: 'b' }, '')
  expect(queue()[1].kind).toBeUndefined()
})

it('changes nothing when the server refuses', async () => {
  vi.spyOn(api, 'setSongKind').mockRejectedValue(new Error('no'))
  vi.spyOn(api, 'setSongLanguage').mockRejectedValue(new Error('no'))
  const before = queue()
  expect([await markSongKind({ id: 'a' }, 'instrumental'), await markSongLanguage({ id: 'a' }, 'ja')]).toEqual([false, false])
  expect(queue()).toBe(before)
  expect(useUI.getState().toasts.map((t) => [t.kind, t.text])).toEqual([['error', 'no'], ['error', 'no']])
})

it('takes over marks the server made', async () => {
  await syncSongKinds(undefined)
  await syncSongKinds({ b: 'accompaniment', elsewhere: 'instrumental' })
  expect(queue().map((s) => s.kind)).toEqual([undefined, 'accompaniment'])
  expect(reload).not.toHaveBeenCalled()
  await syncSongKinds({ a: 'instrumental' })
  expect(reload).toHaveBeenCalledTimes(1)
})

it('marks the language a song is sung in, and takes it off', async () => {
  vi.spyOn(api, 'setSongLanguage').mockResolvedValue({ songId: '', language: '' })
  await markSongLanguage({ id: 'a' }, 'ja')
  expect(queue()[0]).toMatchObject({ language: 'ja', languageSource: 'song' })
  await markSongLanguage({ id: 'a' }, '')
  expect([queue()[0].language, queue()[0].languageSource]).toEqual([undefined, undefined])
})
