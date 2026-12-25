// Shared by the e2e scripts that run against a real Liner.
//   LINER_URL   default http://127.0.0.1:5173
//   LINER_USER  a Liner administrator, default admin
//   LINER_PASS  its password
//   THEME       light or dark, default dark
// The first argument of a script is the directory for its screenshots.
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

export const base = process.env.LINER_URL ?? 'http://127.0.0.1:5173'
export const out = process.argv[2] ?? 'shots'
export const USER = process.env.LINER_USER ?? 'admin'
export const PASS = process.env.LINER_PASS ?? ''

// The scripts find controls by their Chinese labels.
export const LOCALE = 'zh-CN'
export const THEME = process.env.THEME ?? 'dark'

/** Fill in the login form and wait for the album grid. */
export async function login(page, user = USER, pass = PASS) {
  await page.goto(base)
  await page.fill('input[autocomplete=username]', user)
  if (await page.locator('.login-card input[autocomplete=new-password]').count())
    throw new Error('this Liner has no accounts yet: create the administrator first (LINER_ADMIN_USER / LINER_ADMIN_PASSWORD)')
  await page.fill('input[type=password]', pass)
  await page.click('.login-card .btn.primary')
  await page.waitForSelector('.shell, .login-error:not(:empty)')
  const error = page.locator('.login-error')
  if (await error.count()) {
    const text = await error.textContent().catch(() => '')
    if (text) throw new Error(`login failed: ${text}`)
  }
  await page.waitForSelector('.acard', { timeout: 20000 })
}

/**
 * A browser with one page. Page and console errors are collected; finish()
 * prints them and exits with 1 if there are any. Requests the service worker
 * makes do not pass through page.route(), so only pwa.mjs lets it run.
 */
export async function start({ viewport = { width: 1440, height: 900 }, touch = false, serviceWorkers = 'block' } = {}) {
  mkdirSync(out, { recursive: true })
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader'] })
  const errors = []
  const open = async (view = viewport) => {
    const page = await browser.newPage({ viewport: view, hasTouch: touch, isMobile: touch, locale: LOCALE, colorScheme: THEME, serviceWorkers })
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
    // 401: the session check before logging in
    page.on('console', (m) => m.type() === 'error' && !m.text().includes('401') && errors.push('console: ' + m.text()))
    return page
  }
  const page = await open()
  const shot = async (name, p = page) => {
    await p.screenshot({ path: `${out}/${name}.png` })
    console.log('shot', name)
  }
  /** run one part; a failure is recorded with a screenshot and the next part still runs */
  const step = async (name, fn) => {
    try {
      await fn()
    } catch (e) {
      errors.push(`${name}: ${e.message.split('\n').slice(0, 4).join(' ')}`)
      await shot('fail-' + name)
    }
  }
  const finish = async () => {
    await browser.close()
    console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'no errors')
    process.exit(errors.length ? 1 : 0)
  }
  return { page, open, errors, shot, step, finish }
}

/**
 * Give every song the same lyrics (with translation and romaji), in this
 * browser only: the test library has none, and nothing is saved or searched
 * online.
 */
export async function mockLyrics(page, moreTranslations = []) {
  const time = (i) => `[${String(Math.floor((i * 4) / 60)).padStart(2, '0')}:${String((i * 4) % 60).padStart(2, '0')}.00]`
  const lines = (text) => Array.from({ length: 60 }, (_, i) => time(i) + text[i % text.length]).join('\n')
  await page.route(/\/api\/songs\/[^/]+\/lyrics$/, (route) =>
    route.request().method() !== 'GET'
      ? route.abort()
      : route.fulfill({
          json: {
            found: true,
            stored: true,
            source: 'manual',
            format: 'lrc',
            content: lines(['夜の街に光が落ちる', '静かな風が頬を撫でた', 'まだ見ぬ朝を待ちながら', '僕らは歩き続ける']),
            translations: [{ lang: 'zh-CN', content: lines(['光落在夜晚的街道', '静静的风拂过脸颊', '等待着未曾见过的清晨', '我们继续前行']) }, ...moreTranslations],
            romaji: lines(['yoru no machi ni hikari ga ochiru', 'shizuka na kaze ga hoo o nadeta', 'mada minu asa o machinagara', 'bokura wa arukitsuzukeru']),
            offsetMs: 0,
            instrumental: false,
          },
        }),
  )
  await page.route('**/api/lyrics/search?*', (route) => route.fulfill({ json: { candidates: [] } }))
}

/** picks an option of Liner's dropdown (components/Select.tsx) by its value */
export async function choose(trigger, value) {
  await trigger.click()
  await trigger.page().locator(`.ui-select-pop [role=option][data-value="${value}"]`).click()
  await trigger.page().locator('.ui-select-pop').waitFor({ state: 'detached' })
}

/** answers Liner's confirm dialog (components/ConfirmDialog.tsx) with its confirm button */
export async function confirmYes(page) {
  await page.locator('.confirm-modal .confirm-actions .btn').last().click()
  await page.locator('.confirm-modal').waitFor({ state: 'detached' })
}

// The generated albums only have covers. Now Playing offers the booklet
// shortcut only for albums with at least one inside page.
export async function mockBooklet(page) {
  await page.route(/\/api\/albums\/[^/?]+$/, async (route) => {
    if (route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    const album = await response.json()
    album.booklet = [{ id: 1, position: 1, title: album.name, text: album.artist }]
    await route.fulfill({ response, json: album })
  })
}
