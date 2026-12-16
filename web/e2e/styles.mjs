// Screenshots every lumina style in Now Playing, plus the settings drawer and
// style picker. Fails on page errors.
//   LINER_PASS=... node e2e/styles.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { choose, login, mockLyrics, start } from './lib.mjs'

const { page, shot, finish } = await start()
await mockLyrics(page)
await login(page)
await page.click('.acard-art >> nth=0')
await page.waitForSelector('.album-sleeve')
await page.waitForTimeout(1200)
await page.click('.album-actions .btn.primary')
await page.waitForTimeout(1200)
await page.click('.pb-art')
await page.waitForSelector('.lumina .stage')
await page.waitForSelector('.lumina .stage:has-text("夜の街")')
await page.evaluate(() => window.__engine.seek(32))
await page.waitForTimeout(2500)

const names = ['apple', 'ktv', 'spotify', 'space', 'cinema', 'live', 'livehouse', 'tide', 'vinyl', 'bloom', 'prism', 'cd']
const openStyles = async () => {
  // Keep the dock visible while Playwright waits for a stable click target.
  await page.evaluate(() => window.__engine.pause())
  await page.click('.style-btn')
  await page.evaluate(() => window.__engine.play())
}
await page.keyboard.press('4')
await page.keyboard.press('c')
await openStyles()
assert.equal(await page.locator('.sp-chip[aria-pressed=true]').getAttribute('data-style'), 'apple')
assert.deepEqual(await page.locator('.style-key kbd').allTextContents(), ['1', '2', '3'])
const logos = await page.locator('.sp-chip .style-logo').evaluateAll(async (images) => {
  await Promise.all(images.map((img) => img.decode()))
  return Object.fromEntries(images.map((img) => [img.closest('.sp-chip').dataset.style, img.currentSrc]))
})
assert.equal(new Set(Object.values(logos)).size, names.length)
const keyFor = (id) => page.locator(`.style-row:has([data-style="${id}"]) .style-key`)
await choose(keyFor('live'), '6')
await keyFor('livehouse').click()
assert.equal(await page.locator('.ui-select-pop [data-value="6"]').getAttribute('aria-disabled'), 'true')
await page.locator('.ui-select-pop [data-value="C"]').click()
await page.keyboard.press('Escape')
for (const [i, name] of names.entries()) {
  if (i < 3) await page.keyboard.press(String(i + 1))
  else if (name === 'live') await page.keyboard.press('6')
  else if (name === 'livehouse') await page.keyboard.press('c')
  else {
    await openStyles()
    await page.click(`[data-style="${name}"]`)
  }
  await page.waitForTimeout(3200)
  if (name.startsWith('live')) await page.waitForSelector('.st-' + name + ' .concert-main')
  await page.mouse.move(700 + i, 400)
  await page.waitForTimeout(300)
  assert.equal(await page.locator('.style-btn .style-logo').evaluate((img) => img.currentSrc), logos[name], name)
  await shot(`style-${i + 1}-${name}`)
}
await page.keyboard.press('1')
await page.waitForTimeout(3000)
await page.keyboard.press('s')
await page.waitForTimeout(800)
assert.equal(await page.locator('.style-link .style-logo').evaluate((img) => img.currentSrc), logos.apple)
await shot('style-settings')
await page.keyboard.press('Escape')
await openStyles()
await page.waitForTimeout(500)
await choose(keyFor('livehouse'), '')
await choose(keyFor('live'), '')
await shot('style-picker')

await finish()
