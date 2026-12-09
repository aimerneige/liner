// Artist pictures: fetch all from Deezer (needs internet), pick a photo,
// upload one through the cropper, remove them again. Then a two-disc case
// turning its flip tray. Fails on page errors.
//   LINER_URL=http://127.0.0.1:5173 LINER_PASS=... node e2e/artists.mjs out/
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
const step = async (name, fn) => {
  try {
    await fn()
  } catch (e) {
    errors.push(`${name}: ${e.message.split('\n')[0]}`)
    await shot('fail-' + name)
  }
}

await page.goto(base)
await page.fill('input[autocomplete=username]', process.env.LINER_USER ?? 'admin')
await page.fill('input[type=password]', process.env.LINER_PASS ?? '')
await page.click('button:has-text("登录")')
await page.waitForSelector('.acard', { timeout: 20000 })

const clearAll = () =>
  page.evaluate(async () => {
    const { artists } = await fetch('/api/artists').then((r) => r.json())
    await Promise.all(artists.filter((a) => a.imageSource).map((a) => fetch(`/api/artists/${encodeURIComponent(a.id)}/image`, { method: 'DELETE' })))
  })
await clearAll()

await step('fetch-all', async () => {
  await page.click('.nav-link:has-text("艺术家")')
  await page.waitForSelector('.artist-card')
  await page.click('button:has-text("自动获取图片")')
  await page.waitForSelector('button:has-text("自动获取图片")', { timeout: 60000 })
  await page.waitForTimeout(1500)
  await shot('a1-fetched')
  const got = await page.evaluate(() => fetch('/api/artists').then((r) => r.json()).then((r) => r.artists.filter((a) => a.imageSource === 'deezer').map((a) => a.name)))
  console.log('fetched:', got.join(', '))
  if (!got.length) throw new Error('no artist picture fetched')
})

await step('pick', async () => {
  await page.click('.artist-card:has-text("米津玄師")')
  await page.waitForSelector('.artist-tools')
  await page.click('.artist-tools button:has-text("挑选照片")')
  await page.waitForSelector('.pick-item', { timeout: 20000 })
  await page.waitForFunction(() => [...document.querySelectorAll('.pick-item img')].every((i) => i.complete), null, { timeout: 15000 })
  const broken = await page.$$eval('.pick-item img', (imgs) => imgs.filter((i) => !i.naturalWidth).length)
  if (broken) throw new Error(`${broken} candidate pictures did not load`)
  await page.waitForTimeout(500)
  await shot('a2-pick')
  await page.click('.pick-item >> nth=0')
  await page.waitForSelector('.pick-modal', { state: 'detached' })
  await page.waitForTimeout(800)
  await shot('a3-picked')
})

await step('upload', async () => {
  const png = await page.screenshot()
  await page.locator('.artist-tools input[type=file]').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: png })
  await page.waitForSelector('.cropper')
  await page.waitForTimeout(600)
  await shot('a4-crop')
  await page.click('.cropper button:has-text("使用裁剪结果")')
  await page.waitForSelector('.artist-tools button:has-text("移除上传")', { timeout: 15000 })
  await page.click('.artist-tools button:has-text("移除上传")')
  await page.waitForSelector('.artist-tools button:has-text("移除")', { state: 'detached', timeout: 15000 })
})
await clearAll()

await step('two-discs', async () => {
  await page.click('.nav-link:has-text("唱片柜")')
  await page.waitForSelector('.spine')
  await page.waitForTimeout(1000)
  await page.click('.spine[title$="The Book"]')
  await page.waitForSelector('.cv .disc-pick', { timeout: 10000 })
  await page.waitForTimeout(2200)
  await shot('d1-disc1')
  const discOn = () => page.evaluate(() => document.querySelector('.cv .disc-pick button.on')?.textContent)
  const clickBox = async (sel) => {
    const b = await page.locator(sel).boundingBox()
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
  }
  // turn the page by the tray's corner, like a book
  await clickBox('.jc-corner.right.top')
  await page.waitForTimeout(350)
  await shot('d2-turning')
  await page.waitForTimeout(1300)
  if ((await discOn()) !== 'DISC 2') throw new Error('corner did not turn to disc 2: ' + (await discOn()))
  await shot('d3-disc2')
  await clickBox('.jc-corner.left.bottom')
  await page.waitForTimeout(1600)
  if ((await discOn()) !== 'DISC 1') throw new Error('corner did not turn back: ' + (await discOn()))
  await page.click('.cv .disc-pick button:has-text("DISC 2")')
  await page.waitForTimeout(1600)
  // the disc on the turned tray plays
  // (by position: the disc's hover easing keeps Playwright's stability check waiting)
  const r = await page.locator('.jc-leaf-face.back .jc-disc').boundingBox()
  await page.mouse.click(r.x + r.width * 0.3, r.y + r.height * 0.3)
  await page.waitForTimeout(800)
  const playing = await page.evaluate(() => document.querySelector('.cv-actions .btn.primary')?.textContent)
  if (!playing?.includes('暂停')) throw new Error('disc 2 did not play: ' + playing)
  // front ↔ back: the case lifts while it turns
  await page.click('.cv-views button:has-text("背面")')
  await page.waitForTimeout(380)
  await shot('d4-flip-lift')
  await page.keyboard.press('Escape')
})

console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no errors')
await browser.close()
process.exit(errors.length ? 1 : 0)
