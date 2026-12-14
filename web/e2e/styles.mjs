// Screenshots every lumina style in Now Playing, plus the settings drawer and
// style picker. Fails on page errors.
//   LINER_PASS=... node e2e/styles.mjs out/   (see lib.mjs)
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

const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', 'c']
const names = ['apple', 'ktv', 'spotify', 'space', 'cinema', 'live', 'tide', 'vinyl', 'bloom', 'station', 'cd']
for (let i = 0; i < keys.length; i++) {
  await page.keyboard.press(keys[i])
  await page.waitForTimeout(3200)
  await page.mouse.move(700 + i, 400) // keep chrome visible
  await page.waitForTimeout(300)
  await shot(`style-${keys[i]}-${names[i]}`)
}
await page.keyboard.press('1')
await page.waitForTimeout(3000)
await page.keyboard.press('s')
await page.waitForTimeout(800)
await shot('style-settings')
await page.keyboard.press('Escape')
await page.click('.style-btn')
await page.waitForTimeout(500)
await shot('style-picker')

await finish()
