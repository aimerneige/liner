// Screenshots every lumina style in Now Playing, plus the settings drawer and
// style picker. Fails on page errors.
//   LINER_PASS=... node e2e/styles.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { login, mockLyrics, start } from './lib.mjs'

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
await page.keyboard.press('4')
await page.keyboard.press('c')
await page.click('.style-btn')
assert.equal(await page.locator('.sp-chip[aria-pressed=true]').getAttribute('data-style'), 'apple')
assert.deepEqual(await page.locator('.style-key kbd').allTextContents(), ['1', '2', '3'])
const keyFor = (id) => page.locator(`.style-row:has([data-style="${id}"]) select`)
await keyFor('live').selectOption('6')
assert.equal(await keyFor('livehouse').locator('option[value="6"]').evaluate(o => o.disabled), true)
await keyFor('livehouse').selectOption('C')
await page.keyboard.press('Escape')
for (const [i, name] of names.entries()) {
  if (i < 3) await page.keyboard.press(String(i + 1))
  else if (name === 'live') await page.keyboard.press('6')
  else if (name === 'livehouse') await page.keyboard.press('c')
  else {
    await page.click('.style-btn')
    await page.click(`[data-style="${name}"]`)
  }
  await page.waitForTimeout(3200)
  if (name.startsWith('live')) await page.waitForSelector('.st-' + name + ' .concert-main')
  await page.mouse.move(700 + i, 400)
  await page.waitForTimeout(300)
  await shot(`style-${i + 1}-${name}`)
}
await page.keyboard.press('1')
await page.waitForTimeout(3000)
await page.keyboard.press('s')
await page.waitForTimeout(800)
await shot('style-settings')
await page.keyboard.press('Escape')
await page.click('.style-btn')
await page.waitForTimeout(500)
await keyFor('livehouse').selectOption('')
await keyFor('live').selectOption('')
await shot('style-picker')

await finish()
