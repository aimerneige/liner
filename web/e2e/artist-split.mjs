// Joint credits: "YOASOBI / Reol" is split by its tags, "YOASOBI × Mili" stays
// one artist until split by hand. Run against the throwaway library in
// scripts/e2e.sh. Edits Liner metadata.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { base, login, start } from './lib.mjs'

const { page, step, shot, finish } = await start()
await login(page)
const get = async (path) => (await page.request.get(base + '/api/' + path)).json()
const { albums } = await get('albums')
const joint = albums.find((a) => a.name === 'Joint Single')
const tagged = albums.find((a) => a.name === 'Tagged Pair')
const links = page.locator('.album-artist a')
const cards = page.locator('.artist-name')
const box = page.locator('.ed-artists')
const save = page.locator('#ed-meta .btn.primary')

await step('tagged', async () => {
  await page.goto(base + '/album/' + tagged.id)
  await expect(page.locator('.album-artist')).toHaveText('YOASOBI / Reol')
  await expect(links).toHaveText(['YOASOBI', 'Reol'])
  await page.goto(base + `/album/${tagged.id}/edit`)
  await expect(box).toHaveValue('YOASOBI\nReol')
  await expect(box).not.toBeEditable()
  await shot('tagged')
})

await step('split', async () => {
  await page.goto(base + '/album/' + joint.id)
  await expect(links).toHaveText(['YOASOBI × Mili'])
  await page.goto(base + `/album/${joint.id}/edit`)
  await expect(box).toHaveValue('YOASOBI × Mili')
  await box.fill('YOASOBI\nMili')
  await shot('editor')
  await save.click()
  await expect.poll(async () => (await get('albums/' + joint.id)).artists.length).toBe(2)
  await page.goto(base + '/artists')
  await expect(cards.filter({ hasText: /^Mili$/ })).toHaveCount(1)
  await expect(cards.filter({ hasText: /^YOASOBI$/ })).toHaveCount(1)
  await expect(cards.filter({ hasText: '×' })).toHaveCount(0)
  await shot('artists')
  await page.goto(base + '/album/' + joint.id)
  await expect(page.locator('.album-artist')).toHaveText('YOASOBI × Mili')
  await links.nth(1).click()
  await expect(page.locator('.artist-hero h1')).toHaveText('Mili')
  await expect(page.locator('.agrid > *')).toHaveCount(1)
  await page.goBack()
  await links.first().click()
  await expect(page.locator('.artist-hero h1')).toHaveText('YOASOBI')
  await expect(page.locator('.agrid > *')).toHaveCount(3)
  await shot('artist')
  assert.deepEqual((await get('search?q=Mili')).artists.map((a) => a.name), ['Mili'])
})

await step('undo', async () => {
  await page.goto(base + `/album/${joint.id}/edit`)
  await expect(box).toHaveValue('YOASOBI\nMili')
  await box.fill('')
  await save.click()
  await expect(box).toHaveValue('YOASOBI × Mili')
})
await finish()
