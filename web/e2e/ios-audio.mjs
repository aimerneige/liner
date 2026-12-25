// Playing as on an iPhone, where songs must not go through WebAudio: iOS
// suspends that in the background. Chromium does not, so this only shows that
// everything works without; a real iPhone has to show the rest.
import assert from 'node:assert/strict'
import { login, start } from './lib.mjs'

const { page, shot, step, finish } = await start({ viewport: { width: 390, height: 844 }, touch: true })
await page.addInitScript(() => {
  const ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  Object.defineProperty(navigator, 'userAgent', { get: () => ua })
})
const state = () =>
  page.evaluate(() => {
    const e = window.__engine
    return { ctx: e.ctx?.state, paused: e.audio.paused, muted: e.audio.muted, t: e.audio.currentTime, src: e.audio.src, freq: Math.max(...e.freq) }
  })
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 15000 })

await step('plain', async () => {
  await login(page)
  await page.locator('.acard-play').first().tap()
  await until(() => window.__engine.audio.currentTime > 0.5)
  const s = await state()
  assert.equal(s.ctx, undefined)
  assert.equal(s.paused, false)
  assert.equal(s.muted, false)

  // the next song starts by itself
  await page.evaluate(() => window.__engine.seek(window.__engine.audio.duration - 0.3))
  await until((src) => window.__engine.audio.src !== src && window.__engine.audio.currentTime > 0.3, s.src)
  assert.equal((await state()).ctx, undefined)
})

await step('karaoke', async () => {
  await page.evaluate(() => window.__engine.setKaraoke(true))
  await until(() => window.__engine.ctx?.state === 'running')
  const { t, muted } = await state()
  assert.equal(muted, false)
  await until((t) => window.__engine.audio.currentTime > t + 0.3, t)
  await page.evaluate(() => window.__engine.setKaraoke(false))
})
await shot('playing')
await finish()
