// The Now Playing settings drawer offers, in every style, only the options
// that style reads (lumina/styles/options.ts). Screenshots each drawer.
//   LINER_PASS=... node e2e/drawer.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { login, mockLyrics, start } from './lib.mjs'

const { page, shot, finish } = await start()
await mockLyrics(page)
await login(page)
await page.click('.acard-art >> nth=0')
await page.waitForSelector('.album-sleeve')
await page.click('.album-actions .btn.primary')
await page.waitForTimeout(1200)
await page.click('.pb-art')
await page.waitForSelector('.lumina .stage:has-text("夜の街")')

// style: [colour, motion slider, background choices, dimming, spectrum, romanization, pangu, beat sync]
const want = {
  apple: [false, true, 4, true, true, true, true, false],
  ktv: [true, true, 4, true, false, true, true, false],
  spotify: [true, false, 0, false, true, false, true, false],
  space: [true, true, 0, false, false, false, false, false],
  cinema: [false, true, 3, true, false, false, true, false],
  live: [true, true, 0, true, false, true, true, true],
  livehouse: [true, true, 0, true, false, true, true, true],
  tide: [true, true, 0, true, false, true, true, false],
  vinyl: [false, false, 0, false, false, true, true, false],
  bloom: [true, true, 0, true, false, true, true, false],
  prism: [true, true, 3, true, true, true, true, false],
  cd: [false, false, 0, false, true, true, true, false],
}
// the canvas of some styles sits over the dock, so click through it
const press = (sel) => page.locator(sel).first().evaluate((el) => el.click())
const has = (text) => page.locator(`.drawer :text-is("${text}")`).count().then((n) => n > 0)
for (const [name, [color, slider, bg, dim, spectrum, roman, pangu, beat]] of Object.entries(want)) {
  await press('.style-btn')
  await press(`[data-style="${name}"]`)
  await page.waitForTimeout(2500)
  await press('.dock :is([title="设置 (S)"], [data-tip="设置 (S)"])')
  await page.waitForSelector('.drawer .sec')
  const got = [
    await has('色彩'),
    await has('动画强度'),
    await page.locator('.drawer .seg').filter({ hasText: '纯色' }).or(page.locator('.drawer .seg').filter({ hasText: '色板流体' })).locator('button').count(),
    await has('背景压暗'),
    await has('音频频谱'),
    await has('显示罗马音 / 注音'),
    await has('中西文间距'),
    await has('观众跟随节拍'),
  ]
  assert.deepEqual(got, [color, slider, bg, dim, spectrum, roman, pangu, beat], name)
  if (!slider) assert.ok(await has('动画效果'), name)
  await page.locator('.drawer-body').evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await page.waitForTimeout(200)
  await shot(`drawer-${name}`)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(300)
}
await finish()
