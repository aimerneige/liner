// A joint credit ("YOASOBI × Mili") is two artists, and can be marked as one.
// Run against the throwaway library in scripts/e2e.sh. Edits Liner metadata.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { base, login, start } from './lib.mjs'

const { page, step, shot, finish } = await start()
await login(page)
const get = async (path) => (await page.request.get(base + '/api/' + path)).json()
const album = (await get('albums')).albums.find((a) => a.name === 'Joint Single')
const links = page.locator('.album-artist a')
const cards = page.locator('.artist-name')

await step('split', async () => {
  await page.goto(base + '/artists')
  await expect(cards.filter({ hasText: /^Mili$/ })).toHaveCount(1)
  await expect(cards.filter({ hasText: /^YOASOBI$/ })).toHaveCount(1)
  await expect(cards.filter({ hasText: '×' })).toHaveCount(0)
  await shot('artists')
  await page.goto(base + '/album/' + album.id)
  await expect(page.locator('.album-artist')).toHaveText('YOASOBI × Mili')
  await expect(links).toHaveText(['YOASOBI', 'Mili'])
  await shot('album')
  await links.nth(1).click()
  await expect(page.locator('.artist-hero h1')).toHaveText('Mili')
  await expect(page.locator('.agrid > *')).toHaveCount(1)
  await page.goBack()
  await links.first().click()
  await expect(page.locator('.artist-hero h1')).toHaveText('YOASOBI')
  await expect(page.locator('.agrid > *')).toHaveCount(2)
  await shot('artist')
  assert.deepEqual((await get('search?q=Mili')).artists.map((a) => a.name), ['Mili'])
})

await step('mark', async () => {
  const box = page.locator('.ed-artists')
  const save = page.locator('#ed-meta .btn.primary')
  await page.goto(base + `/album/${album.id}/edit`)
  await expect(box).toHaveValue('YOASOBI\nMili')
  await shot('editor')
  await box.fill('YOASOBI × Mili')
  await save.click()
  await expect.poll(async () => (await get('albums/' + album.id)).artists.length).toBe(1)
  await page.goto(base + '/artists')
  await expect(cards.filter({ hasText: 'YOASOBI × Mili' })).toHaveCount(1)
  await page.goto(base + `/album/${album.id}/edit`)
  await box.fill('')
  await save.click()
  await expect(box).toHaveValue('YOASOBI\nMili')
})
await finish()
