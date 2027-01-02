import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AlbumDetail, Asset } from '../api/client'
import { useCaseOriginals } from '../lib/caseOriginals'
import type { CaseArt } from '../packaging/caseArt'
import { useUI } from '../store/ui'
import { OriginalsToggle, useShownCase } from './CaseOriginals'

const album = {
  id: 'a', name: 'Strip', artist: 'River', coverUrl: '/api/cover/al-a', sourceCoverUrl: '/api/cover/al-a', packaging: {},
  discs: [{ no: 1, tracks: [] }], booklet: [], extras: [],
  assets: [{ id: 7, kind: 'back', url: '/api/assets/7' }, { id: 8, kind: 'disc', discNo: 1, url: '/api/assets/8' }] as Asset[],
} as unknown as AlbumDetail

/** pictures asked for, each waiting to be answered */
let asked: { src: string; decode: () => Promise<void>; answer: (ok: boolean) => void }[]
let art: CaseArt
function Case() {
  const shown = useShownCase(album, 0, 1)
  art = shown.art
  return <OriginalsToggle className="" loading={shown.loading} />
}

beforeEach(() => {
  asked = []
  vi.stubGlobal('Image', class {
    src = ''
    answer: (ok: boolean) => void = () => {}
    constructor() {
      asked.push(this as never)
    }
    decode() {
      return new Promise<void>((yes, no) => (this.answer = (ok) => (ok ? yes() : no(new Error('broken')))))
    }
  })
  useCaseOriginals.setState({ on: false })
  useUI.setState({ toasts: [] })
})
afterEach(() => {
  vi.unstubAllGlobals()
  localStorage.clear()
})

it('shows each original once it has loaded, two at a time, and the copy of one that does not', async () => {
  const el = document.createElement('div')
  const root = createRoot(el)
  const button = () => el.querySelector('button')!
  try {
    flushSync(() => root.render(<Case />))
    const originals = () => asked.map((i) => i.src).filter((src) => !src.includes('size='))
    expect(art.backInlay).toBe('/api/assets/7?size=2048')
    expect(originals()).toEqual([])
    expect(button().getAttribute('aria-pressed')).toBe('false')

    flushSync(() => button().click())
    expect(localStorage.getItem('liner.caseOriginals')).toBe('1')
    await vi.waitFor(() => expect(originals()).toHaveLength(2))
    expect(button().getAttribute('aria-busy')).toBe('true')
    expect(art.backInlay).toBe('/api/assets/7?size=2048')

    for (const src of ['/api/assets/7?exact=1', '/api/assets/8?exact=1', '/api/cover/al-a']) {
      await vi.waitFor(() => expect(originals()).toContain(src))
      asked.find((i) => i.src === src)!.answer(!src.includes('/8'))
    }
    await vi.waitFor(() => expect(button().getAttribute('aria-busy')).toBe('false'))
    expect(art.backInlay).toBe('/api/assets/7?exact=1')
    expect(art.frontCover).toBe('/api/cover/al-a')
    expect(art.discLabels).toEqual(['/api/assets/8?size=2048'])
    expect(useUI.getState().toasts).toHaveLength(1)

    flushSync(() => button().click())
    expect(art.backInlay).toBe('/api/assets/7?size=2048')
    expect(localStorage.getItem('liner.caseOriginals')).toBeNull()
  } finally {
    flushSync(() => root.unmount())
  }
})
