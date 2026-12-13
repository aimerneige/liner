import { beforeEach, expect, it, vi } from 'vitest'

let light = false
let systemChanged = () => {}

async function load() {
  vi.resetModules()
  return (await import('./theme')).useTheme
}
const shown = () => document.documentElement.dataset.theme

beforeEach(() => {
  localStorage.clear()
  light = false
  window.matchMedia = (() => ({
    get matches() {
      return light
    },
    addEventListener: (_: string, fn: () => void) => (systemChanged = fn),
  })) as unknown as typeof window.matchMedia
})

it('follows the system until a theme is chosen', async () => {
  light = true
  const theme = await load()
  expect(theme.getState().choice).toBe('system')
  expect(shown()).toBe('light')
  light = false
  systemChanged()
  expect(shown()).toBe('dark')
  theme.getState().setTheme('light')
  systemChanged()
  expect(shown()).toBe('light')
})

it('remembers the choice and ignores unknown values', async () => {
  ;(await load()).getState().setTheme('light')
  document.documentElement.dataset.theme = ''
  expect((await load()).getState().choice).toBe('light')
  expect(shown()).toBe('light')
  localStorage.setItem('liner.theme', 'sepia')
  expect((await load()).getState().choice).toBe('system')
})
