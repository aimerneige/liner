// Scans that lie beside the music files, copied to an album's originals from
// the page of its prints. The music folder is read-only for this Liner;
// scripts/e2e.sh put the pictures there.
import assert from 'node:assert/strict'
import { base, login, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
await login(page)
const get = (path) => page.evaluate((p) => fetch(p).then((r) => r.json()), path)
const { albums } = await get('/api/search?q=' + encodeURIComponent('范特西'))
const { id } = albums.find((a) => a.name === '范特西')
const originals = async () => (await get(`/api/albums/${id}/originals`)).originals
const open = async () => {
  await page.click('button:has-text("从音乐文件夹选择")')
  await page.waitForSelector('.pick-modal .orig-pick')
}

await step('list the pictures', async () => {
  await page.goto(`${base}/album/${encodeURIComponent(id)}/prints`)
  await page.waitForSelector('.orig-empty')
  await open()
  assert.deepEqual(await page.locator('.orig-folder > span').allTextContents(), ['Scans', 'BOX SCAN'])
  assert.deepEqual(await page.locator('.orig-pick > span').allTextContents(), ['2.jpg', '10.png', '1.jpg'])
  await page.waitForFunction(() => [...document.querySelectorAll('.orig-pick img')].every((i) => i.complete && i.naturalWidth > 0 && i.naturalWidth <= 256))
  assert.ok(await page.locator('.orig-pick-bar button').isDisabled())
  await page.waitForTimeout(400)
  await shot('1-list')
})

await step('add some', async () => {
  await page.locator('.orig-folder input').first().check()
  assert.equal(await page.locator('.orig-pick.on').count(), 2)
  await page.click('.orig-pick >> nth=1')
  assert.ok(!(await page.locator('.orig-folder input').first().isChecked()))
  await page.click('.orig-pick >> nth=2')
  await shot('2-ticked')
  await page.click('.orig-pick-bar button:has-text("添加所选（2）")')
  await page.waitForSelector('.orig-card >> nth=1')
  await page.waitForFunction(() => !document.querySelector('.orig-drop .spinner'))
  assert.deepEqual((await originals()).map((o) => o.name).sort(), ['2.jpg', 'BOX SCAN/1.jpg'])
  await shot('3-added')
})

await step('what is there cannot be added again', async () => {
  await open()
  assert.deepEqual(await page.locator('.orig-pick').evaluateAll((l) => l.map((b) => b.disabled)), [true, false, true])
  await page.click('.pick-head .icon-btn')
  await page.waitForSelector('.pick-modal', { state: 'detached' })
})

await step('an album without pictures', async () => {
  const { albums } = await get('/api/search?q=' + encodeURIComponent('STRAY'))
  await page.goto(`${base}/album/${encodeURIComponent(albums[0].id)}/prints`)
  await page.click('button:has-text("从音乐文件夹选择")')
  await page.waitForSelector('.pick-empty:has-text("没有 JPG")')
})

await step('phone', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${base}/album/${encodeURIComponent(id)}/prints`)
  await open()
  await page.waitForTimeout(500)
  await shot('4-phone')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
})

await finish()
