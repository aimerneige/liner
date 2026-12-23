import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { useUI } from '../store/ui'
import { watchForNewBuild } from './staleBuild'

const page = (entry: string) => `<script type="module" crossorigin src="/assets/${entry}"></script>`
const fail = async () => {
  window.dispatchEvent(new Event('vite:preloadError'))
  await new Promise((r) => setTimeout(r))
}

beforeEach(() => {
  document.head.innerHTML = page('index-old.js')
  useUI.setState({ toasts: [] })
})
afterEach(() => vi.unstubAllGlobals())

test('offers a reload once, and only when the server has a new build', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  watchForNewBuild()

  fetch.mockRejectedValueOnce(new TypeError('offline'))
  await fail()
  fetch.mockResolvedValueOnce(new Response(page('index-old.js')))
  await fail()
  fetch.mockResolvedValueOnce(new Response('bad gateway', { status: 502 }))
  await fail()
  expect(useUI.getState().toasts).toHaveLength(0)

  fetch.mockResolvedValueOnce(new Response(page('index-new.js')))
  await fail()
  await fail()
  expect(useUI.getState().toasts).toHaveLength(1)
  expect(useUI.getState().toasts[0].action).toBeDefined()
  expect(fetch).toHaveBeenCalledTimes(4)
})
