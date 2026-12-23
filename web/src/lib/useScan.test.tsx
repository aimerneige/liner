import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api } from '../api/client'
import { useScan } from './useScan'

let root: Root
const done = vi.fn()
let shown: { songs: number } | undefined
let set: (p: { active: boolean; empty: boolean; added?: number }) => void

function Probe() {
  const [p, setP] = useState<{ active: boolean; empty: boolean; added?: number }>({ active: true, empty: false })
  set = setP
  shown = useScan(p.active, p.empty, done, p.added)
  return null
}
const mount = () => act(async () => root.render(<Probe />))
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.useFakeTimers()
  done.mockClear()
  root = createRoot(document.createElement('div'))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('counts while the music is read and says when it is done', async () => {
  const scan = vi.spyOn(api, 'scan').mockResolvedValue({ scanning: true, songs: 3 })
  await mount()
  expect(shown).toEqual({ songs: 3 })
  // the list fills up meanwhile, and a look that fails is not the end
  await act(async () => set({ active: false, empty: false }))
  scan.mockRejectedValueOnce(new Error('offline'))
  await wait(1500)
  expect(done).not.toHaveBeenCalled()
  scan.mockResolvedValue({ scanning: false, songs: 9 })
  await wait(1500)
  expect(shown).toBeUndefined()
  expect(done).toHaveBeenCalledOnce()
  const looks = scan.mock.calls.length
  await wait(10_000)
  expect(scan.mock.calls.length).toBe(looks)
})

it('has an empty list loaded once more when the music was read too soon to notice', async () => {
  vi.spyOn(api, 'scan').mockResolvedValue({ scanning: false, songs: 9 })
  await mount()
  expect(done).not.toHaveBeenCalled()
  await act(async () => set({ active: true, empty: true }))
  expect(done).toHaveBeenCalledOnce()
  // still empty, as when every song lacks an album: do not go round in circles
  await act(async () => set({ active: true, empty: false }))
  await act(async () => set({ active: true, empty: true }))
  expect(done).toHaveBeenCalledOnce()
})

it('waits for reading to begin, as it does a moment after the start', async () => {
  const scan = vi.spyOn(api, 'scan').mockResolvedValue({ scanning: false, songs: 0 })
  await mount()
  await act(async () => set({ active: true, empty: true }))
  await wait(3000)
  expect(shown).toBeUndefined()
  expect(done).not.toHaveBeenCalled()
  scan.mockResolvedValue({ scanning: false, songs: 2 }) // read between two looks
  await wait(1500)
  expect(done).toHaveBeenCalledOnce()
})

it('looks out for music that was imported', async () => {
  const scan = vi.spyOn(api, 'scan').mockResolvedValue({ scanning: false, songs: 9 })
  await mount()
  await act(async () => set({ active: false, empty: false, added: 1 }))
  await wait(3000)
  expect(done).not.toHaveBeenCalled()
  scan.mockResolvedValue({ scanning: false, songs: 11 }) // read between two looks
  await wait(1500)
  expect(done).toHaveBeenCalledOnce()
  // nothing new, as when its files take the place of others: once is enough
  await act(async () => set({ active: false, empty: false, added: 0 }))
  await act(async () => set({ active: false, empty: false, added: 2 }))
  await wait(60_000)
  expect(done).toHaveBeenCalledTimes(2)
})
