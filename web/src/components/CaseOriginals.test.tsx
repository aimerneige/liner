import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AlbumDetail, Asset } from '../api/client'
import { useCaseOriginals } from '../lib/caseOriginals'
import type { CaseArt } from '../packaging/caseArt'
import { useUI } from '../store/ui'
import { OriginalsProgress, OriginalsSwitch, useShownCase } from './CaseOriginals'

const album = {
  id: 'a', name: 'Strip', artist: 'River', coverUrl: '/api/cover/al-a', sourceCoverUrl: '/api/cover/al-a', packaging: {},
  discs: [{ no: 1, tracks: [] }], booklet: [], extras: [],
  assets: [{ id: 7, kind: 'back', url: '/api/assets/7', width: 3000, height: 1000 }, { id: 8, kind: 'disc', discNo: 1, url: '/api/assets/8', width: 1000, height: 1000 }] as Asset[],
} as unknown as AlbumDetail

/** what is asked for, each sent as far as the test wants */
let asked: Map<string, { send: (bytes: number) => void; end: () => void; fail: () => void; signal: AbortSignal }>
let art: CaseArt
function Case() {
  const shown = useShownCase(album, 0)
  art = shown.art
  return <><OriginalsSwitch className="" /><OriginalsProgress progress={shown.progress} /></>
}

beforeEach(() => {
  asked = new Map()
  vi.stubGlobal('fetch', (url: string, { signal }: { signal: AbortSignal }) => {
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
    const w = writable.getWriter()
    w.closed.catch(() => {})
    asked.set(url, { signal, send: (n) => void w.write(new Uint8Array(n)), end: () => void w.close(), fail: () => void w.abort(new Error('cut off')) })
    return Promise.resolve(new Response(readable, { headers: { 'Content-Length': '100' } }))
  })
  vi.stubGlobal('Image', class { src = ''; decode() { return Promise.resolve() } })
  let n = 0
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++n}`)
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  useCaseOriginals.setState({ on: false })
  useUI.setState({ toasts: [] })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

it('shows each original once it has loaded, and how far they are', async () => {
  const el = document.createElement('div')
  const root = createRoot(el)
  const button = () => el.querySelector('[role=switch]')!
  const percent = () => Number(el.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow'))
  try {
    flushSync(() => root.render(<Case />))
    expect(art.backInlay).toBe('/api/assets/7?size=2048')
    expect(button().getAttribute('aria-checked')).toBe('false')
    expect([...asked.keys()]).toEqual([])

    flushSync(() => (button() as HTMLButtonElement).click())
    expect(localStorage.getItem('liner.caseOriginals')).toBe('1')
    expect(button().getAttribute('aria-checked')).toBe('true')
    await vi.waitFor(() => expect(asked.size).toBe(2))
    await vi.waitFor(() => expect(percent()).toBe(0))
    const [back, disc, cover] = ['/api/assets/7?exact=1', '/api/assets/8?exact=1', '/api/cover/al-a']

    // the cover and the back come first; the back has three of the five million pixels
    asked.get(back)!.send(100)
    asked.get(back)!.end()
    await vi.waitFor(() => expect(art.backInlay).toMatch(/^blob:/))
    expect(percent()).toBe(60)
    expect(el.textContent).toContain('1 / 3')
    asked.get(cover)!.send(50)
    await new Promise((r) => setTimeout(r, 120))
    asked.get(cover)!.send(25)
    await vi.waitFor(() => expect(percent()).toBeGreaterThan(70))
    expect(percent()).toBeLessThan(80)
    asked.get(cover)!.send(25)
    asked.get(cover)!.end()
    asked.get(disc)!.send(10)
    asked.get(disc)!.fail()
    await vi.waitFor(() => expect(useUI.getState().toasts).toHaveLength(1))
    expect(art.frontCover).toMatch(/^blob:/)
    expect(art.discLabels).toEqual(['/api/assets/8?size=2048'])

    flushSync(() => (button() as HTMLButtonElement).click())
    expect(art.backInlay).toBe('/api/assets/7?size=2048')
    expect(localStorage.getItem('liner.caseOriginals')).toBeNull()
    // back on: what was loaded is there at once, only what failed is asked for again
    asked.clear()
    flushSync(() => (button() as HTMLButtonElement).click())
    expect(art.backInlay).toMatch(/^blob:/)
    await vi.waitFor(() => expect([...asked.keys()]).toEqual([disc]))
    expect(URL.revokeObjectURL).not.toHaveBeenCalled()
  } finally {
    flushSync(() => root.unmount())
  }
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2)
})

it('stops loading when the case is put away', async () => {
  useCaseOriginals.setState({ on: true })
  const root = createRoot(document.createElement('div'))
  flushSync(() => root.render(<Case />))
  await vi.waitFor(() => expect(asked.size).toBe(2))
  flushSync(() => root.unmount())
  expect([...asked.values()].every((a) => a.signal.aborted)).toBe(true)
  expect(useUI.getState().toasts).toEqual([])
})
