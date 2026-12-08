// Visual walkthrough: logs in, visits key screens, saves screenshots.
//   LINER_URL=http://127.0.0.1:5173 LINER_USER=admin LINER_PASS=... node e2e/shots.mjs out/
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const base = process.env.LINER_URL ?? 'http://127.0.0.1:5173'
const out = process.argv[2] ?? 'shots'
mkdirSync(out, { recursive: true })

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
const errors = []
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
page.on('console', (m) => m.type() === 'error' && errors.push('console: ' + m.text()))
const shot = async (name) => {
  await page.screenshot({ path: `${out}/${name}.png` })
  console.log('shot', name)
}

await page.goto(base)
await page.waitForSelector('.login-card')
await page.waitForTimeout(900)
await shot('01-login')
await page.fill('input[autocomplete=username]', process.env.LINER_USER ?? 'admin')
await page.fill('input[type=password]', process.env.LINER_PASS ?? '')
await page.click('button:has-text("登录")')
await page.waitForSelector('.acard')
await page.waitForTimeout(1200)
await shot('02-library-grid')
await page.hover('.acard-art >> nth=0')
await page.waitForTimeout(700)
await shot('03-card-hover')

await page.click('button:has-text("CD 架")')
await page.waitForTimeout(1500)
await shot('04-shelf')
await page.click('button:has-text("封面")')
await page.waitForTimeout(600)

await page.click('.acard-art >> nth=0')
await page.waitForTimeout(250)
await shot('05-album-landing')
await page.waitForTimeout(2600)
await shot('06-album-open')

await page.click('.jc-disc')
await page.waitForTimeout(2500)
await shot('07-album-playing')

await page.click('button:has-text("歌词本")')
await page.waitForTimeout(900)
await shot('08-booklet')
await page.keyboard.press('ArrowRight')
await page.waitForTimeout(350)
await shot('09-booklet-turning')
await page.waitForTimeout(1200)
await shot('10-booklet-turned')
await page.keyboard.press('Escape')
await page.waitForTimeout(500)

await page.click('.pb-art')
await page.waitForTimeout(1500)
// jump into the song so lyrics are mid-line
await page.evaluate(() => window.__engine.seek(32))
await page.waitForTimeout(2500)
await shot('11-now-playing')

await page.click('button[aria-label="编辑歌词"]')
await page.waitForTimeout(700)
await page.click('button:has-text("在线搜索")')
await page.waitForSelector('.lp-card', { timeout: 30000 })
await page.waitForTimeout(900)
await shot('12-lyrics-search')
await page.keyboard.press('Escape')
await page.waitForTimeout(400)
await page.keyboard.press('Escape')
await page.waitForTimeout(600)

await page.click('button:has-text("编辑")')
await page.waitForTimeout(900)
await shot('13-editor')

console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no page errors')
await browser.close()
