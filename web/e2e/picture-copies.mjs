// Uploaded pictures are shown as compressed WebP copies; the original loads
// only under the magnifier and for a case zoomed in on. Edits Liner data.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { base, login, start } from './lib.mjs'

const { page, shot, step, finish } = await start()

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

await finish()
