// The page of an album's original scans: uploading, looking at one, cutting one
// for a part of the case, and what stays when the part is cut again.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { base, login, start } from './lib.mjs'

const { page, shot, step, finish } = await start()

/** a back insert at 16 px a millimetre, wider than any copy that is made */
const insert = async () =>
  Buffer.from(
    await page.evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 154 * 32
      c.height = 118 * 32
      const g = c.getContext('2d')
      for (const [colour, x, w] of [['#cc2222', 0, 8], ['#225599', 8, 138], ['#22aa55', 146, 8]]) {
        g.fillStyle = colour
        g.fillRect(x * 32, 0, w * 32, c.height)
      }
      g.fillStyle = '#ffffff'
      g.fillRect(12 * 32, 10 * 32, 40 * 32, 10 * 32) // which way up
      return c.toDataURL('image/png').split(',')[1]
    }),
    'base64',
  )
const get = (path) => page.evaluate((p) => fetch(p).then((r) => r.json()), path)
const asset = async (kind) => (await get('/api/albums/' + id)).assets.find((a) => a.kind === kind)
const originals = async () => (await get(`/api/albums/${id}/originals`)).originals
const sha = (data) => createHash('sha256').update(data).digest('hex')

await login(page)
await page.click('.acard-art >> nth=0')
await page.waitForSelector('.album-page')
const id = page.url().split('/album/')[1]
/** addresses of pictures the browser asked for */
let asked = []
page.on('request', (r) => r.url().includes('/api/assets/') && asked.push(r.url().replace(base, '')))
const scan = await insert()

await step('upload', async () => {
  await page.goto(`${base}/album/${id}/edit`)
  await page.click('.edit-head button:has-text("纸品管理")')
  await page.waitForSelector('.orig-empty')
  await shot('1-empty')
  await page.locator('.orig-drop input[type=file]').setInputFiles([
    { name: '背卡 600dpi.png', mimeType: 'image/png', buffer: scan },
    { name: '同一张.png', mimeType: 'image/png', buffer: scan },
  ])
  await page.waitForSelector('.orig-card')
  await page.waitForFunction(() => !document.querySelector('.orig-drop .spinner'))
  assert.equal((await originals()).length, 1, 'the same file is kept once')
  assert.equal(await page.locator('.orig-uses .chip.accent').count(), 0)
})

const [original] = await originals()

await step('look at the original', async () => {
  assert.ok(asked.length && asked.every((u) => u.includes('size=')), 'the page itself shows copies: ' + asked)
  asked = []
  await page.click('.orig-view')
  await page.waitForFunction(() => document.querySelector('.orig-stage img')?.naturalWidth === 154 * 32)
  assert.deepEqual(asked, [original.url], 'the uploaded file itself')
  await page.click('.orig-stage img')
  await page.waitForSelector('.orig-stage.actual')
  await shot('2-original')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.orig-lightbox', { state: 'detached' })
  const served = await page.evaluate(async (u) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', await (await fetch(u)).arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join(''), original.url).catch(() => null)
  if (served) assert.equal(served, sha(scan), 'unchanged') // crypto.subtle needs a secure page
})

await step('cut it for the back insert', async () => {
  await page.click('.orig-actions button:has-text("裁切使用")')
  await page.click('.rel-target[data-target=inlay]')
  await page.waitForURL(/\/edit$/)
  await page.waitForSelector('.cutter .cut-line.fold')
  await page.waitForTimeout(500)
  await shot('3-cut')
  await page.click('.cutter .crop-apply')
  await page.waitForSelector('.cutter', { state: 'detached' })
  await page.waitForFunction(() => !document.querySelector('.ed-sheet .spinner'))
  const back = await asset('back')
  assert.equal(back.original, original.id)
  assert.ok(back.width > 4300 && back.width < 4500, 'as large as in the scan: ' + back.width)
  const spine = await asset('spine')
  assert.ok(Math.abs(spine.cut.x + spine.cut.w - back.cut.x) < 1e-5, 'neighbours')
})

await step('the case never loads the original', async () => {
  asked = []
  await page.reload()
  await page.waitForSelector('.jc-lid, .jc-front, [data-mesh]', { state: 'attached' })
  await page.click('.edit-preview-ctl .seg button:has-text("背面")')
  await page.waitForTimeout(1500)
  await shot('4-case')
  assert.ok(asked.length > 0)
  assert.ok(!asked.includes(original.url), 'not here')
  const types = await page.evaluate(async (us) => Promise.all([...new Set(us)].map((u) => fetch(u).then((r) => r.headers.get('content-type')))), asked)
  assert.ok(types.every((x) => x === 'image/webp'), String(types))
  const full = await page.evaluate(async (u) => { const i = new Image(); i.src = u; await i.decode(); return i.naturalWidth }, (await asset('back')).url)
  assert.equal(full, 4096, 'the largest copy')
})

await step('cut again, from the original', async () => {
  await page.click('.ed-sheet[data-sheet=inlay] button:has-text("调整切线")')
  await page.waitForSelector('.cutter .cut-line.fold')
  await page.waitForTimeout(400)
  assert.equal(await page.locator('.cutter header p').textContent(), original.name)
  const at = await page.locator('.cut-line[data-line="1"]').evaluate((e) => parseFloat(e.style.left))
  assert.ok(Math.abs(at - (8 / 154) * 100) < 0.6, 'fold where it was, got ' + at)
  // upside down: the spines change places
  await page.click('.cutter .crop-rotate >> nth=1')
  await page.click('.cutter .crop-rotate >> nth=1')
  await page.waitForTimeout(300)
  await page.click('.cutter .crop-apply')
  await page.waitForSelector('.cutter', { state: 'detached' })
  await page.waitForFunction(() => !document.querySelector('.ed-sheet .spinner'))
  const left = await page.evaluate(async (u) => {
    const i = new Image()
    i.src = u + '?exact=1'
    await i.decode()
    const c = document.createElement('canvas')
    c.width = c.height = 1
    c.getContext('2d').drawImage(i, i.naturalWidth / 2, i.naturalHeight / 2, 1, 1, 0, 0, 1, 1)
    return [...c.getContext('2d').getImageData(0, 0, 1, 1).data].slice(0, 3)
  }, (await asset('spine')).url)
  assert.deepEqual(left, [0x22, 0xaa, 0x55])
  assert.equal((await originals()).length, 1, 'still the one original')
})

await step('choose one on the edit page', async () => {
  await page.click('#ed-booklet button:has-text("选择原图")')
  await page.click('.orig-pick >> nth=0')
  await shot('5-pick')
  await page.click('.orig-pick-bar button')
  await page.waitForSelector('.cutter .crop-apply')
  await page.waitForTimeout(400)
  await page.click('.cutter .crop-apply')
  await page.waitForSelector('.cutter', { state: 'detached' })
  await page.waitForFunction(() => !document.querySelector('#ed-booklet .spinner'))
  assert.ok((await originals())[0].uses.some((u) => u.page === 1))
})

await step('an uploaded cover is no print', async () => {
  await page.locator('.ed-sheet[data-sheet=cover] input[type=file]').setInputFiles([{ name: 'cover.png', mimeType: 'image/png', buffer: scan }])
  await page.click('dialog.artwork-cropper .btn.primary:not([disabled])')
  await page.waitForSelector('dialog.artwork-cropper', { state: 'detached' })
  await page.waitForFunction(() => !document.querySelector('.ed-sheet .spinner'))
  const cover = await asset('cover')
  assert.ok(cover.cut && cover.original !== original.id, 'cut from its own file')
  assert.equal(cover.width, cover.height)
  assert.equal((await originals()).length, 1, 'not among the scans')
})

await step('delete only what is not in use', async () => {
  await page.goto(`${base}/album/${id}/prints`)
  await page.waitForSelector('.orig-uses .chip.accent')
  await shot('6-used')
  assert.ok(await page.locator('.orig-actions .icon-btn').isDisabled())
  assert.equal((await page.request.delete(base + original.url)).status(), 409)
  const detail = await get('/api/albums/' + id)
  await page.evaluate(async ({ assets, pages }) => {
    for (const a of assets) await fetch('/api/assets/' + a, { method: 'DELETE' })
    for (const p of pages) await fetch('/api/booklet/' + p, { method: 'DELETE' })
  }, { assets: detail.assets.map((a) => a.id), pages: detail.booklet.map((p) => p.id) })
  await page.reload()
  await page.waitForSelector('.orig-card')
  await page.click('.orig-actions .icon-btn')
  await page.click('.confirm-actions .danger-solid')
  await page.waitForSelector('.orig-empty')
  assert.deepEqual(await originals(), [])
})

await step('phone', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.orig-drop input[type=file]').setInputFiles([{ name: 'a.png', mimeType: 'image/png', buffer: scan }])
  await page.waitForSelector('.orig-card')
  await page.waitForTimeout(500)
  await shot('7-phone')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
})

await finish()
