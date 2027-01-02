// Uploaded pictures are shown as compressed WebP copies; larger ones load only
// under the magnifier and for a case zoomed in on, and the originals for a case
// when that is switched on. Edits Liner data.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { base, login, start } from './lib.mjs'

const { page, errors, shot, step, finish } = await start()

/** a scan-like PNG: hardly compressible without loss */
const scan = async (width, height) => {
  const data = await page.evaluate(
    ({ width, height }) => {
      const c = document.createElement('canvas')
      c.width = width
      c.height = height
      const g = c.getContext('2d')
      const px = g.createImageData(width, height)
      for (let i = 0; i < px.data.length; i++) px.data[i] = i % 4 === 3 ? 255 : 150 + ((i >> 2) % width) / 40 + Math.random() * 12
      g.putImageData(px, 0, 0)
      g.fillStyle = '#a02020'
      g.font = '90px serif'
      g.fillText('LINER NOTES', width / 8, height / 2)
      return c.toDataURL('image/png').split(',')[1]
    },
    { width, height },
  )
  return { name: 'scan.png', mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }
}

await login(page)
const { albums } = await (await page.request.get(base + '/api/albums')).json()
const { id } = albums[0]
const post = async (path, multipart) => {
  const r = await page.request.post(`${base}/api/albums/${id}/${path}`, { multipart, headers: { Origin: base } })
  assert.equal(r.status(), 201, path + ': ' + (await r.text()))
}
await post('booklet', { title: 'one', text: '', file: await scan(1800, 1800) })
await post('assets', { kind: 'back', file: await scan(1500, 1180) })
await post('assets', { kind: 'obi', file: await scan(1500, 1210) })
assert.equal((await page.request.put(`${base}/api/albums/${id}/packaging`, { data: { obiEnabled: true }, headers: { Origin: base } })).status(), 200)
const album = await (await page.request.get(`${base}/api/albums/${id}`)).json()
const pageUrl = album.booklet[0].imageUrl
const backUrl = album.assets.find((a) => a.kind === 'back').url

/** pictures of Liner's own the page has loaded since the last call: address -> type and bytes */
let loaded = new Map()
page.on('response', async (r) => {
  const u = new URL(r.url())
  if (!u.pathname.startsWith('/api/assets/')) return
  const seen = { type: r.headers()['content-type'], bytes: Number(r.headers()['content-length']) }
  loaded.set(u.pathname + u.search, seen)
})
const originals = () => [...loaded.keys()].filter((u) => !u.includes('size='))

await step('booklet and magnifier', async () => {
  await page.goto(`${base}/album/${id}`)
  await page.click('.album-page button:has-text("歌词本")')
  const copy = page.locator(`.bk-book img[src="${pageUrl}?size=2048"]`)
  // the cover comes first
  if (!(await copy.count())) await page.keyboard.press('ArrowRight')
  await expect(copy.first()).toBeVisible()
  await expect.poll(() => loaded.get(pageUrl + '?size=2048')?.type).toBe('image/webp')
  await page.waitForTimeout(900)
  assert.deepEqual(originals(), [], 'only copies so far')
  await page.getByRole('button', { name: '放大镜' }).click()
  await expect.poll(() => loaded.get(pageUrl)?.type).toBe('image/png')
  const [small, full] = [loaded.get(pageUrl + '?size=2048').bytes, loaded.get(pageUrl).bytes]
  console.log(`page: ${full} bytes as uploaded, ${small} as shown`)
  assert.ok(small < full / 3, `${small} of ${full}`)
  await page.waitForTimeout(700)
  await shot('1-magnifier')
})

await step('case', async () => {
  loaded = new Map()
  await page.goto(`${base}/cabinet?open=${encodeURIComponent(id)}`)
  await page.waitForSelector('.cv')
  await expect.poll(() => [...loaded.keys()]).toContain(backUrl + '?size=2048')
  await page.waitForTimeout(2000)
  assert.deepEqual(originals(), [], 'a case taken out shows copies')
  await page.click('.cv-views button:has-text("360°")')
  await page.click('.cv-orbit-bar button:is([title="打开全屏 360° 检视台"], [data-tip="打开全屏 360° 检视台"])')
  await page.waitForSelector('.ci')
  await page.waitForTimeout(900)
  assert.deepEqual(originals(), [], 'so does the inspector')
  for (let i = 0; i < 3; i++) await page.click('.ci-zoom button >> nth=-1')
  await expect.poll(originals).toContain(backUrl)
  await page.waitForTimeout(700)
  await shot('2-zoomed-case')
})

// a scan kept whole, with the back cut from its left and the strip all of it
const original = await (
  await page.request.post(`${base}/api/albums/${id}/originals`, { multipart: { file: await scan(2600, 1000) }, headers: { Origin: base } })
).json()
const cut = (kind, w) => post('assets', { kind, original: String(original.id), cut: JSON.stringify({ rotation: 0, x: 0, y: 0, w, h: 1 }) })
await cut('back', 0.5)
await cut('obi', 1)
const after = await (await page.request.get(`${base}/api/albums/${id}`)).json()
const [cutBack, cutObi] = ['back', 'obi'].map((kind) => after.assets.find((a) => a.kind === kind).url)
const exact = () => [...loaded.keys()].filter((u) => u.includes('exact=1'))
const cabinet = async () => {
  await page.goto(`${base}/cabinet?open=${encodeURIComponent(id)}`)
  await page.waitForSelector('.cv .jc')
}
const orbit = () => page.click('.cv-views button:has-text("360°")')
const inspect = () => page.click('.cv-orbit-bar button:is([title="打开全屏 360° 检视台"], [data-tip="打开全屏 360° 检视台"])')
const toggle = (where) => page.locator(`${where} [role=switch]:has-text("原图")`)
const loading = page.getByRole('progressbar', { name: '正在加载原图' })
/** the back's card: its address and how many pixels wide it is */
const back = (where) => page.locator(`${where} .jc-insert`).evaluate((i) => [i.src.replace(/^.*\/api/, '/api').replace(/^blob:.*/, 'blob'), i.naturalWidth])
const copy = [cutBack + '?size=2048', 1300]
/** as slow as asked for, in bytes a second; 0: as fast as it goes */
const cdp = await page.context().newCDPSession(page)
await cdp.send('Network.enable')
const network = async (speed) => {
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: !!speed })
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 0, downloadThroughput: speed || -1, uploadThroughput: -1 })
}

await step('originals in a case are off until they are asked for', async () => {
  loaded = new Map()
  await cabinet()
  await expect.poll(() => [...loaded.keys()]).toContain(cutBack + '?size=2048')
  await page.waitForTimeout(1500)
  assert.deepEqual([...originals(), ...exact()], [])
  await orbit()
  await expect(toggle('.cv')).toHaveAttribute('aria-checked', 'false')
  assert.deepEqual(await back('.cv'), copy)

  await network(1_200_000)
  await toggle('.cv').click()
  await expect(toggle('.cv')).toHaveAttribute('aria-checked', 'true')
  await expect(loading).toBeVisible()
  await expect.poll(async () => Number(await loading.getAttribute('aria-valuenow'))).toBeGreaterThan(15)
  assert.deepEqual(await back('.cv'), copy, 'the copy is shown meanwhile')
  await expect(loading).toHaveCSS('opacity', '1')
  await shot('3-originals-loading')
  await network(0)
  await expect(loading).toHaveCount(0)
  assert.deepEqual(await back('.cv'), ['blob', 1300], 'every pixel of the scan')
  // a part as PNG, all of a scan as the file that was uploaded
  assert.equal(loaded.get(cutBack + '?exact=1').type, 'image/png')
  const file = await (await page.request.get(base + original.url)).body()
  assert.equal(loaded.get(cutObi + '?exact=1').bytes, file.length)
  assert.match(await page.locator('.cv .jc-obi-front').evaluate((el) => el.style.backgroundImage), /^url\("blob:/)
  await shot('4-originals-cabinet')
})

await step('the 360° view too, and after a reload', async () => {
  await inspect()
  await expect(toggle('.ci')).toHaveAttribute('aria-checked', 'true')
  await expect.poll(() => back('.ci')).toEqual(['blob', 1300])
  await page.waitForTimeout(700)
  await shot('5-originals-inspector')
  await cabinet()
  await expect.poll(() => back('.cv')).toEqual(['blob', 1300])
  await orbit()
  await toggle('.cv').click()
  await expect.poll(() => back('.cv')).toEqual(copy)
})

await step('an original that does not load leaves the copy', async () => {
  await page.route('**/api/assets/*?exact=1', (r) => (r.request().url().includes(cutBack + '?') ? r.abort() : r.continue()))
  await cabinet()
  await orbit()
  await toggle('.cv').click()
  await expect(page.getByText('1 张原图没能加载')).toBeVisible()
  await expect(loading).toHaveCount(0)
  assert.deepEqual(await back('.cv'), copy)
  await page.unroute('**/api/assets/*?exact=1')
  // the one made to fail
  errors.splice(errors.findIndex((e) => e.includes('ERR_FAILED')), 1)
})

await step('zooming in', async () => {
  await cabinet()
  await orbit()
  await inspect()
  await page.click('.ci-angles button:has-text("背面")')
  await page.waitForTimeout(700)
  const card = () => page.locator('.ci .jc-insert').evaluate((i) => { const b = i.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height } })
  const before = await card()
  // towards the pointer: what is under it stays there
  const at = { x: before.x + before.w * 0.8, y: before.y + before.h * 0.3 }
  await page.mouse.move(at.x, at.y)
  for (let i = 0; i < 20; i++) await page.mouse.wheel(0, -200)
  await expect(page.locator('.ci-readout')).toHaveText('6.00×')
  await page.waitForTimeout(1500)
  const near = await card()
  assert.ok(Math.abs(near.w / before.w - 6) < 0.1, `${before.w} -> ${near.w}`)
  for (const [axis, size, part] of [['x', 'w', 0.8], ['y', 'h', 0.3]]) assert.ok(Math.abs((at[axis] - near[axis]) / near[size] - part) < 0.02, `${axis} stays under the pointer`)
  // laid out as large as it is seen, or the browser would stretch a small drawing of it
  assert.ok((await page.locator('.ci .jc-view').evaluate((v) => Number(getComputedStyle(v).zoom))) >= 6)
  await shot('6-zoomed-in')
  await page.mouse.down({ button: 'right' })
  await page.mouse.move(at.x - 120, at.y + 60, { steps: 4 })
  await page.mouse.up({ button: 'right' })
  await page.waitForTimeout(400)
  const moved = await card()
  assert.ok(Math.abs(moved.x - near.x + 120) < 3 && Math.abs(moved.y - near.y - 60) < 3, `moved ${moved.x - near.x}, ${moved.y - near.y}`)
  // outside the stage a click neither closes the view nor is lost: the case turns
  await page.mouse.click(at.x - 500, at.y)
  await expect(page.locator('.ci')).toBeVisible()
  await page.keyboard.press('r')
  await page.waitForTimeout(1200)
  await expect(page.locator('.ci-readout')).toHaveText('1.00×')
  const again = await page.locator('.ci .jc-view').evaluate((v) => Number(getComputedStyle(v).zoom))
  assert.ok(again <= 2, `laid out ${again} times as large at rest`)
})

await step('zooming in on a case from the cabinet', async () => {
  await cabinet()
  await orbit()
  const box = await page.locator('.cv .jc').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  for (let i = 0; i < 20; i++) await page.mouse.wheel(0, -200)
  await expect(page.locator('.cv-orbit-hint')).toContainText('6.0×')
  await page.waitForTimeout(1200)
  await shot('7-zoomed-in-cabinet')
  // beside the case and below it everything works as before
  await page.click('.cv-views button:has-text("背面")')
  await expect(page.locator('.cv-views button:has-text("背面")')).toHaveClass('on')
  await expect(page.locator('.cv .jc-stage.is-zoomed')).toHaveCount(0)
})

await step('on a phone', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await cabinet()
  await orbit()
  await expect(toggle('.cv')).toBeVisible()
  await page.waitForTimeout(1600)
  await shot('8-originals-phone')
  await inspect()
  await expect(toggle('.ci')).toBeVisible()
  await page.waitForTimeout(900)
  await shot('9-originals-phone-inspector')
  await toggle('.ci').click()
})

await finish()
