// Joint credits: "YOASOBI / Reol" is split by its tags, "YOASOBI × Mili" stays
// one artist until split by hand. Run against the throwaway library in
// scripts/e2e.sh. Edits Liner metadata.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { base, login, start } from './lib.mjs'

const { page, open, step, shot, finish } = await start()
await login(page)
const get = async (path) => (await page.request.get(base + '/api/' + path)).json()
const { albums } = await get('albums')
const joint = albums.find((a) => a.name === 'Joint Single')
const tagged = albums.find((a) => a.name === 'Tagged Pair')
const links = page.locator('.album-artist a')
const cards = page.locator('.artist-name')
const dialog = page.getByRole('dialog', { name: '拆分艺术家' })
const box = dialog.locator('textarea')
const card = (name) => page.locator('.artist-card').filter({ has: page.getByText(name, { exact: true }) })
const title = page.locator('.artist-hero h1')

await step('tagged', async () => {
  await page.goto(base + '/album/' + tagged.id)
  await expect(page.locator('.album-artist')).toHaveText('YOASOBI / Reol')
  await expect(links).toHaveText(['YOASOBI', 'Reol'])
  await shot('tagged')
})

await step('split', async () => {
  await page.goto(base + '/album/' + joint.id)
  await expect(links).toHaveText(['YOASOBI × Mili'])
  // from the list, choosing the artist
  await page.goto(base + '/artists')
  await page.click('.artists-head button:has-text("拆分艺术家")')
  await card('YOASOBI × Mili').click()
  await expect(box).toHaveValue('YOASOBI × Mili')
  const split = dialog.locator('.btn.primary')
  await expect(split).toBeDisabled()
  await box.fill('YOASOBI × Mili\nMili') // the credit cannot be one of its own artists
  await split.click()
  await expect(page.locator('.toast').filter({ hasText: '至少填写两位' })).toBeVisible()
  await box.fill('YOASOBI\nMili')
  await shot('dialog')
  await split.click()
  await expect(dialog).toHaveCount(0)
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
  await page.waitForTimeout(700)
  await shot('artist')
  assert.deepEqual((await get('search?q=Mili')).artists.map((a) => a.name), ['Mili'])
})

const restore = async (sure) => {
  await page.locator('.album-actions button', { hasText: '联名' }).click()
  await page.locator('.joint-pop button', { hasText: 'YOASOBI × Mili' }).click()
  await page.locator('.confirm-modal .btn', { hasText: sure ? '恢复' : '取消' }).click()
}

await step('undo', async () => {
  await page.locator('.album-actions button', { hasText: '联名' }).click()
  await page.waitForTimeout(400)
  await shot('joint')
  await page.keyboard.press('Escape')
  await expect(page.locator('.joint-pop')).toHaveCount(0)
  await restore(false)
  await expect(page.locator('.confirm-modal')).toHaveCount(0)
  await expect(title).toHaveText('YOASOBI')
  await restore(true)
  await expect(title).toHaveText('YOASOBI × Mili')
  await expect(page.locator('.agrid > *')).toHaveCount(1)
  // and from the artist's own page
  await page.locator('.album-actions button', { hasText: '拆分艺术家' }).click()
  await box.fill('Mili\nYOASOBI')
  await dialog.locator('.btn.primary').click()
  await expect(title).toHaveText(/^(Mili|YOASOBI)$/)
  await restore(true)
  await expect(title).toHaveText('YOASOBI × Mili')
  await page.goto(base + `/album/${joint.id}/edit`)
  await expect(page.locator('#ed-meta')).not.toContainText('包含的艺术家')
})

await step('phone', async () => {
  const phone = await open({ width: 390, height: 844 })
  await login(phone)
  await phone.goto(base + '/artists')
  await phone.waitForTimeout(700)
  await shot('phone-list', phone)
  await phone.click('.artists-head button:has-text("拆分艺术家")')
  await phone.locator('.artist-card').filter({ hasText: '×' }).click()
  await phone.waitForTimeout(500)
  await shot('phone', phone)
  const over = await phone.locator('#main-scroll').evaluate((e) => e.scrollWidth - e.clientWidth)
  assert.ok(over < 2)
})
await finish()
