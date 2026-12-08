// Walks the cd-cabinet port: shelf, pulling a case out, the case views, the
// CDP-01 player, the editor and the cropper. Fails on page errors.
//   LINER_URL=http://127.0.0.1:5173 LINER_PASS=... node e2e/cabinet.mjs out/
import { chromium } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'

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
await page.waitForSelector('.cdc .shelf-cd', { timeout: 20000 })
await page.waitForTimeout(1500)
await shot('01-shelf')

await step('open', async () => {
  await page.click('.cdc .shelf-cd >> nth=0')
  await page.waitForSelector('.cdc .active-layer', { timeout: 10000 })
  await page.waitForTimeout(2500)
  await shot('02-case')
})
for (const [i, label] of [['03', '内页'], ['04', '背面']]) {
  await step('view-' + label, async () => {
    const b = page.locator(`.cdc .active-layer button:has-text("${label}")`).first()
    if (await b.count()) {
      await b.click()
      await page.waitForTimeout(1800)
      await shot(`${i}-${label}`)
    }
  })
}
writeFileSync(`${out}/buttons.txt`, (await page.locator('.cdc .active-layer button').allInnerTexts()).join('\n'))

await step('play', async () => {
  const b = page.locator('.cdc .active-layer .track-list button, .cdc .active-layer li button').first()
  await b.click()
  await page.waitForTimeout(3500)
  await shot('05-player')
})
await step('close', async () => {
  await page.click('.cdc .active-layer button:has-text("放回")')
  await page.waitForTimeout(2500)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(2500)
  await shot('06-closed')
})

await step('editor', async () => {
  await page.click('.cdc .shelf-cd >> nth=0')
  await page.waitForSelector('.cdc .active-layer', { timeout: 10000 })
  await page.waitForTimeout(2000)
  await page.click('.cdc .active-layer button:has-text("编辑唱片")')
  await page.waitForSelector('.cdc .album-editor', { timeout: 10000 })
  await page.waitForTimeout(800)
  await shot('07-editor')
})
await step('cropper', async () => {
  const png = await page.screenshot()
  await page.locator('.cdc .album-editor input[type=file]').first().setInputFiles({ name: 'scan.png', mimeType: 'image/png', buffer: png })
  await page.waitForSelector('.cdc .artwork-cropper, .cdc [class*=cropper]', { timeout: 10000 })
  await page.waitForTimeout(1000)
  await shot('08-cropper')
})
await step('save', async () => {
  await page.click('.cdc button:has-text("使用裁剪结果")')
  await page.waitForTimeout(800)
  await page.click('.cdc .album-editor button[type=submit]')
  await page.waitForSelector('.cdc .album-editor', { state: 'detached', timeout: 20000 })
  await page.waitForTimeout(1500)
  await shot('09-saved')
  const id = await page.evaluate(async () => {
    const r = await fetch('/api/albums?type=alphabeticalByName&size=50').then((r) => r.json())
    return r.albums.find((a) => a.coverUrl.startsWith('/api/assets/'))?.id ?? null
  })
  if (!id) throw new Error('uploaded cover not on the server')
  const d = await page.evaluate((id) => fetch('/api/albums/' + encodeURIComponent(id)).then((r) => r.json()), id)
  console.log('saved album', d.name, 'packaging', JSON.stringify(d.packaging), 'assets', d.assets.map((a) => a.kind).join(','))
})

console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no errors')
await browser.close()
process.exit(errors.length ? 1 : 0)
