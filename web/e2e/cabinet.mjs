// Walks the cabinet: shelf, pulling a case out (mid-flight, front, open,
// back), putting it back, the album page, and the editor's cropper.
// Fails on page errors.
//   LINER_URL=http://127.0.0.1:5173 LINER_PASS=... node e2e/cabinet.mjs out/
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
await page.waitForTimeout(1200)
await shot('01-albums')

await page.click('.nav-link:has-text("唱片柜")')
await page.waitForSelector('.spine', { timeout: 20000 })
await page.waitForTimeout(1500)
await shot('02-cabinet')

await step('pull-out', async () => {
  await page.click('.spine >> nth=0')
  await page.waitForTimeout(200)
  await shot('03-flying')
  await page.waitForTimeout(800)
  await shot('04-front')
  await page.waitForTimeout(2000)
  await shot('05-open')
  await page.click('.cv-views button:has-text("背面")')
  await page.waitForTimeout(1500)
  await shot('06-back')
})
await step('play', async () => {
  await page.click('.cv-actions .btn.primary')
  await page.waitForTimeout(2500)
  await shot('07-playing')
})
await step('put-back', async () => {
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)
  await shot('08-returning')
  await page.waitForSelector('.cv', { state: 'detached', timeout: 5000 })
  await page.waitForTimeout(400)
  await shot('09-returned')
})
await step('arrange', async () => {
  const order = () => page.$$eval('.spine', (els) => els.map((e) => e.dataset.spine))
  const before = await order()
  const drag = async (from, to) => {
    const a = await page.locator('.spine').nth(from).boundingBox()
    const b = await page.locator('.spine').nth(to).boundingBox()
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(a.x + a.width / 2 + 8, a.y + a.height / 2, { steps: 4 })
    await page.mouse.move(b.x + b.width / 2 + 2, b.y + b.height / 2, { steps: 12 })
    await page.waitForTimeout(250)
    await page.mouse.up()
    await page.waitForTimeout(700)
  }
  await page.click('button:has-text("整理唱片柜")')
  await page.waitForTimeout(400)
  await drag(0, before.length - 1)
  await shot('09b-arranged')
  const after = await order()
  if (after[after.length - 1] !== before[0]) throw new Error('drag did not move the spine: ' + after.join(','))
  const saved = await page.evaluate(() => fetch('/api/albums?type=alphabeticalByName&size=50').then((r) => r.json()))
  const pos = Object.fromEntries(saved.albums.map((a) => [a.id, a.shelfOrder ?? -1]))
  if (pos[before[0]] !== before.length - 1) throw new Error('order not saved: ' + JSON.stringify(pos))
  await drag(before.length - 1, 0)
  if ((await order()).join() !== before.join()) throw new Error('could not restore order')
  await page.click('button:has-text("完成整理")')
})
await step('album-page', async () => {
  await page.click('.spine >> nth=1')
  await page.waitForTimeout(1500)
  await page.click('.cv-actions button:has-text("专辑页")')
  await page.waitForSelector('.album-page', { timeout: 10000 })
  await page.waitForTimeout(1200)
  await shot('10-album-page')
})
await step('editor', async () => {
  const edit = page.locator('.album-actions button:has-text("编辑")')
  if (!(await edit.count())) return
  await edit.click()
  await page.waitForSelector('.editor', { timeout: 10000 })
  await page.waitForTimeout(900)
  await shot('11-editor')
  const png = await page.screenshot()
  await page.locator('.editor .ed-slot input[type=file]').first().setInputFiles({ name: 'scan.png', mimeType: 'image/png', buffer: png })
  await page.waitForSelector('.cropper', { timeout: 10000 })
  await page.waitForTimeout(900)
  await shot('12-cropper')
  await page.click('.cropper button:has-text("取消")')
  await page.waitForSelector('.cropper', { state: 'detached' })

  // back insert: crop 138:118 and upload
  const back = page.locator('.ed-slot', { has: page.locator('.ed-slot-foot span:text-is("背面")') })
  await back.locator('input[type=file]').setInputFiles({ name: 'back.png', mimeType: 'image/png', buffer: png })
  await page.waitForSelector('.cropper')
  await page.waitForTimeout(600)
  await shot('13-cropper-back')
  await page.click('.cropper button:has-text("使用裁剪结果")')
  await back.locator('.chip:has-text("已上传")').waitFor({ timeout: 15000 })

  // OBI on, wider front flap
  await page.click('.ed-check:has-text("OBI")')
  await page.waitForSelector('.ed-slot-foot span:text-is("OBI")')
  await page.waitForTimeout(800)
  await page.locator('#ed-pack').scrollIntoViewIfNeeded()
  await page.waitForTimeout(500)
  await shot('14-editor-packaging')
  // a disc photo: round crop, then it is what slides out of the sleeve
  const discPng = Buffer.from(
    (
      await page.evaluate(() => {
        const c = document.createElement('canvas')
        c.width = c.height = 800
        const g = c.getContext('2d')
        g.fillStyle = '#f0c419'
        g.fillRect(0, 0, 800, 800)
        for (let r = 380; r > 80; r -= 40) {
          g.beginPath()
          g.arc(400, 400, r, 0, Math.PI * 2)
          g.fillStyle = r % 80 ? '#1d3557' : '#e63946'
          g.fill()
        }
        g.fillStyle = '#fff'
        g.font = 'bold 64px sans-serif'
        g.textAlign = 'center'
        g.fillText('DISC PHOTO', 400, 250)
        return c.toDataURL('image/png').split(',')[1]
      })
    ),
    'base64',
  )
  const disc = page.locator('.ed-slot', { has: page.locator('.ed-slot-foot span:text-matches("^碟面")') }).first()
  await disc.locator('input[type=file]').setInputFiles({ name: 'disc.png', mimeType: 'image/png', buffer: discPng })
  await page.waitForSelector('.cropper')
  await page.waitForTimeout(600)
  await shot('15-cropper-disc')
  await page.click('.cropper button:has-text("使用裁剪结果")')
  await disc.locator('.chip:has-text("已上传")').waitFor({ timeout: 15000 })

  // the case beside the forms shows the changes: open it
  await page.click('.edit-preview-ctl button:has-text("打开")')
  await page.waitForTimeout(1500)
  await shot('16a-editor-preview-open')
  await page.click('.edit-head button:has-text("专辑页")')
  await page.waitForSelector('.album-sleeve')
  await page.waitForTimeout(800)
  await page.hover('.album-sleeve')
  await page.waitForTimeout(900)
  await shot('16-album-sleeve-disc')

  // persisted on the server?
  const id = decodeURIComponent(page.url().split('/album/')[1])
  const d = await page.evaluate((id) => fetch('/api/albums/' + encodeURIComponent(id)).then((r) => r.json()), id)
  if (!d.packaging?.obiEnabled) throw new Error('OBI setting not saved: ' + JSON.stringify(d.packaging))
  if (!d.assets.some((a) => a.kind === 'back')) throw new Error('back insert not saved')
  if (!d.discUrl) throw new Error('disc photo not in album view')

  // the album grid card slides out the disc photo too
  await page.click('.nav-link:has-text("专辑")')
  await page.waitForSelector('.acard')
  await page.waitForTimeout(1000)
  await page.hover(`.acard:has-text("${d.name}") .acard-art`)
  await page.waitForTimeout(900)
  await shot('17-card-disc')

  // the case and its animation live in the cabinet
  await page.goBack()
  await page.waitForSelector('.album-sleeve')
  await page.click('button:has-text("在唱片柜中查看")')
  await page.waitForSelector('.cv', { timeout: 10000 })
  await page.waitForTimeout(1300)
  await shot('18-cabinet-obi-front')
  await page.waitForTimeout(1500)
  await shot('19-cabinet-open-disc')
  await page.click('.cv-views button:has-text("背面")')
  await page.waitForTimeout(1500)
  await shot('20-cabinet-back-upload')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.cv', { state: 'detached', timeout: 5000 })

  // restore the dev album
  // edit from the cabinet too
  await page.goto(base + '/cabinet?open=' + encodeURIComponent(id))
  await page.waitForSelector('.cv', { timeout: 10000 })
  await page.waitForTimeout(1500)
  await page.click('.cv-head button[aria-label="编辑"]')
  await page.waitForSelector('.edit-page .editor', { timeout: 10000 })
  await page.waitForTimeout(600)
  for (const slot of [back, disc]) {
    await slot.locator('button[aria-label^="删除上传"]').click()
    await slot.locator('.chip:has-text("自动生成")').waitFor({ timeout: 15000 })
  }
  await page.click('.ed-check:has-text("OBI")')
  await page.waitForTimeout(800)
})

console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no errors')
await browser.close()
process.exit(errors.length ? 1 : 0)
