import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

let root: Root
let page: HTMLElement

/** The labels of the rows, in a browser or in one of the client's windows. */
async function labels(bridge?: 'linerDesktop' | 'linerClient') {
  if (bridge) vi.stubGlobal(bridge, { version: async () => '2.0.0', update: async () => null, settings: () => new Promise(() => {}), on: () => () => {} })
  vi.resetModules() // lib/desktop looks for the bridge once
  const { AboutSection } = await import('./AboutSection')
  const { useUI } = await import('../../store/ui')
  const { useI18nStore } = await import('../../i18n')
  useI18nStore.getState().setLocale('en')
  useUI.setState({ me: { username: 'ann', isAdmin: false, canEdit: false, netease: false, connected: true, version: '1.2.3' } })
  await act(async () => root.render(<AboutSection />))
  return [...page.querySelectorAll('.set-label > div')].map((x) => x.textContent)
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  page = document.createElement('div')
  root = createRoot(page)
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})

it('says the version of the server in a browser', async () => {
  expect(await labels()).toEqual(['Liner 1.2.3'])
})

it('tells the desktop client from the server it shows', async () => {
  expect(await labels('linerClient')).toEqual(['Liner 2.0.0', 'Liner server 1.2.3'])
})

it('has one version in the desktop client, server included', async () => {
  expect(await labels('linerDesktop')).toEqual(['Liner 2.0.0', 'Data', 'Log'])
})
