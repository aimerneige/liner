import { beforeEach, expect, it, vi } from 'vitest'
import desktopLyricsHtml from '../../desktop-lyrics.html?raw'
import indexHtml from '../../index.html?raw'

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

it('keeps HTML entry points free of inline scripts for CSP', () => {
  for (const [name, html] of [
    ['index.html', indexHtml],
    ['desktop-lyrics.html', desktopLyricsHtml],
  ] as const) {
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    expect(scripts.length, name).toBeGreaterThan(0)
    for (const [, attrs, body] of scripts) {
      expect(attrs, `${name} script must load via src`).toMatch(/\bsrc=/)
      expect(body.trim(), `${name} script must not have inline body`).toBe('')
    }
  }
  expect(indexHtml).toContain('<script src="/theme-init.js"></script>')
})
