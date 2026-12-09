// Screenshots every lumina style in Now Playing, plus the settings drawer and
// style picker. Fails on page errors.
//   LINER_URL=http://127.0.0.1:5173 LINER_PASS=... node e2e/styles.mjs out/
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const base = process.env.LINER_URL ?? 'http://127.0.0.1:5173'
const out = process.argv[2] ?? 'shots'
mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--enable-unsafe-swiftshader'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => m.type() === 'error' && !m.text().includes('401') && errors.push('console: ' + m.text()))
const shot = async (name) => {
  await page.screenshot({ path: `${out}/${name}.png` })
  console.log('shot', name)
}

await page.goto(base)
await page.fill('input[autocomplete=username]', process.env.LINER_USER ?? 'admin')
await page.fill('input[type=password]', process.env.LINER_PASS ?? '')
await page.click('button:has-text("登录")')
await page.waitForSelector('.acard')
// STRAY SHEEP (sorted first by default? pick by title to be sure)
await page.click('.acard:has-text("STRAY SHEEP") .acard-art')
await page.waitForSelector('.album-sleeve')
await page.waitForTimeout(1200)
await page.click('.album-actions .btn.primary')
await page.waitForTimeout(1200)
await page.click('.pb-art')
await page.waitForSelector('.lumina .stage')
await page.evaluate(() => window.__engine.seek(32))
await page.waitForTimeout(2500)

const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0']
const names = ['apple', 'ktv', 'spotify', 'space', 'cinema', 'live', 'neon', 'vinyl', 'zen', 'lab']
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

console.log(errors.length ? 'ERRORS:\n' + [...new Set(errors)].join('\n') : 'no page errors')
await browser.close()
process.exit(errors.length ? 1 : 0)
