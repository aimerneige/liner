// Backdrop photos: upload them for an album and an artist, see them behind
// the lyrics, fall back from album to artist, switch to the cover and back.
// Run against the throwaway library in scripts/e2e.sh. Edits Liner data.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { base, confirmYes, login, mockLyrics, start } from './lib.mjs'

const { page, step, shot, finish } = await start()
await mockLyrics(page)
await login(page)
const get = async (path) => (await page.request.get(base + '/api/' + path)).json()
const album = (await get('albums')).albums.find((a) => a.songCount >= 2 && a.artistId)

/** a picture made in the browser: colour bands, so cross-fades show */
const picture = async (name, width, height, hue) => {
  const data = await page.evaluate(
    ([w, h, hue]) => {
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const g = c.getContext('2d')
      const grad = g.createLinearGradient(0, 0, w, h)
      grad.addColorStop(0, `hsl(${hue},70%,55%)`)
      grad.addColorStop(1, `hsl(${hue + 120},70%,25%)`)
      g.fillStyle = grad
      g.fillRect(0, 0, w, h)
      g.fillStyle = 'rgba(255,255,255,.85)'
      g.beginPath()
      g.arc(w / 2, h / 2, Math.min(w, h) / 4, 0, Math.PI * 2)
      g.fill()
      return c.toDataURL('image/jpeg', 0.9).split(',')[1]
    },
    [width, height, hue],
  )
  return { name, mimeType: 'image/jpeg', buffer: Buffer.from(data, 'base64') }
}

const photoCount = () => page.locator('.photos-item').count()

await step('album photos', async () => {
  await page.goto(base + '/album/' + album.id + '/edit')
  const sec = page.locator('#ed-photos')
  await sec.scrollIntoViewIfNeeded()
  await expect(sec.locator('.photos-empty')).toBeVisible()
  await sec.locator('input[type=file]').setInputFiles([await picture('a.jpg', 1600, 900, 10), await picture('b.jpg', 1600, 1000, 200)])
  await expect(sec.locator('.photos-item')).toHaveCount(2)
  assert.equal((await get('albums/' + album.id)).photos.length, 2)
  // photos are not artwork: the case keeps its parts
  assert.ok(!(await get('albums/' + album.id)).assets.some((a) => a.kind === 'photo'))
  await shot('album-photos')
})

await step('artist photos', async () => {
  await page.goto(base + '/artist/' + album.artistId)
  const sec = page.locator('.artist-photos')
  await sec.scrollIntoViewIfNeeded()
  await sec.locator('input[type=file]').setInputFiles([await picture('p.jpg', 900, 1400, 300)])
  await expect(sec.locator('.photos-item')).toHaveCount(1)
  await shot('artist-photos')
})

await step('behind the lyrics', async () => {
  await page.goto(base + '/album/' + album.id)
  await page.click('.album-actions .btn.primary')
  await page.click('.pb-art')
  await page.waitForSelector('.lumina .stage')
  await page.keyboard.press('1')
  await expect(page.locator('.st-apple .photo-bg .pb-fill')).toHaveCount(1, { timeout: 10000 })
  await expect(page.locator('.st-apple canvas.ambient-bg')).toHaveCount(0)
  await page.waitForTimeout(2600)
  await shot('apple-photo')
  await page.keyboard.press('2')
  await expect(page.locator('.st-ktv .photo-bg .pb-fill')).toHaveCount(1, { timeout: 10000 })
  await page.waitForTimeout(2600)
  await shot('ktv-photo')
  await page.keyboard.press('1')
  await expect(page.locator('.st-apple .photo-bg')).toHaveCount(1, { timeout: 10000 })
})

await step('cover instead', async () => {
  await page.keyboard.press('s')
  const seg = page.locator('.panel-host .seg').first()
  await expect(seg.locator('button.on')).toHaveText('照片')
  await seg.locator('button:has-text("封面")').click()
  await expect(page.locator('.st-apple .photo-bg')).toHaveCount(0)
  await expect(page.locator('.st-apple .ambient-bg')).toHaveCount(1)
  await shot('settings-cover')
  await seg.locator('button:has-text("照片")').click()
  await expect(page.locator('.st-apple .photo-bg')).toHaveCount(1)
  await page.keyboard.press('Escape')
})

await step('artist fallback', async () => {
  await page.keyboard.press('Escape') // close the player, the music goes on
  await page.goto(base + '/album/' + album.id + '/edit')
  const sec = page.locator('#ed-photos')
  for (let i = 0; i < 2; i++) {
    await sec.locator('.photos-item').first().hover()
    await sec.locator('.photos-del').first().click()
    await confirmYes(page)
  }
  await expect(sec.locator('.photos-empty')).toBeVisible()
  await page.click('.pb-art')
  // a portrait photo on a wide screen: whole, over a blurred copy
  await expect(page.locator('.st-apple .photo-bg .pb-whole')).toHaveCount(1, { timeout: 10000 })
  await page.waitForTimeout(2600)
  await shot('apple-artist-photo')
})

await step('none', async () => {
  await page.keyboard.press('Escape')
  await page.goto(base + '/artist/' + album.artistId)
  const sec = page.locator('.artist-photos')
  await sec.locator('.photos-item').first().hover()
  await sec.locator('.photos-del').first().click()
  await confirmYes(page)
  await expect(sec.locator('.photos-empty')).toBeVisible()
  assert.equal(await photoCount(), 0)
  await page.click('.pb-art')
  await expect(page.locator('.st-apple .ambient-bg')).toHaveCount(1, { timeout: 10000 })
  await expect(page.locator('.st-apple .photo-bg')).toHaveCount(0)
  await page.keyboard.press('s')
  await expect(page.locator('.bg-photo-hint')).toBeVisible()
  await shot('settings-no-photos')
})

await finish()
