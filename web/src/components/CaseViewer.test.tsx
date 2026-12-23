import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api, type AlbumDetail, type Song } from '../api/client'
import { CaseViewer } from './CaseViewer'

const song = (id: string, discNumber: number) => ({ id, title: `Song ${id}`, track: 1, discNumber, albumId: 'box', duration: 200 }) as Song
const box = (discs: number[]): AlbumDetail => ({
  id: 'box', name: 'Best Box Chapter.04', artist: 'River', songCount: discs.length, duration: 200,
  coverUrl: '/cover', sourceCoverUrl: '/cover', starred: false, original: { name: 'Best Box Chapter.04', artist: 'River' }, notes: '', obiText: '',
  discs: discs.map((no) => ({ no, tracks: [song(`d${no}`, no)] })), assets: [], booklet: [], extras: [], photos: [], canEdit: false,
})

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it.each([
  ['only disc 4', [4], 'Song d4'],
  ['discs 2 and 3', [2, 3], 'Song d2'],
  ['discs 1 and 2', [1, 2], 'Song d1'],
])('lists the tracks of an album with %s', async (_, discs, first) => {
  vi.spyOn(api, 'album').mockResolvedValue(box(discs))
  const el = document.createElement('div')
  const root = createRoot(el)
  try {
    flushSync(() => root.render(
      <MemoryRouter>
        <CaseViewer album={box(discs)} from={new DOMRect(0, 0, 10, 100)} findSlot={() => undefined} onClosed={() => {}} />
      </MemoryRouter>,
    ))
    await vi.waitFor(() => expect(document.querySelector('.cv-tracks .cv-name')?.textContent).toBe(first))
    expect(document.querySelectorAll('.cv-tracks .cv-name')).toHaveLength(1)
  } finally {
    flushSync(() => root.unmount())
  }
})
