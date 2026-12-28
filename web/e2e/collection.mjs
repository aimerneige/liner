// The physical records somebody owns and wants: noted in the editor, shown on
// the album's page, sorted and filtered by in the library, and the wish list.
// MusicBrainz is not asked. Edits Liner data.
import { expect } from '@playwright/test'
import { base, choose, confirmYes, login, start } from './lib.mjs'

const { page, step, shot, finish } = await start()
await login(page)
const { albums } = await (await page.request.get(base + '/api/albums?type=alphabeticalByName&size=500')).json()
const named = (name) => albums.find((a) => a.name === name)
const detail = async (a) => (await page.request.get(base + '/api/albums/' + a.id)).json()
const book = named('The Book')
const stray = named('STRAY SHEEP')
const form = page.locator('#ed-copy')

await step('edit', async () => {
  await page.goto(`${base}/album/${book.id}/edit`)
  const owned = form.locator('input[name=owned]')
  await expect(owned).not.toBeChecked()
  await owned.check()
  await form.locator('input[name=purchased]').fill('2024-05-03')
  await form.locator('input[name=price]').fill('3300')
  await form.locator('input[name=currency]').fill('jpy')
  await form.locator('input[name=condition]').fill('NM')
  await form.locator('input[name=location]').fill('书房 A3')
  await form.scrollIntoViewIfNeeded()
  await shot('form')
  await form.locator('.btn.primary').click()
  await expect.poll(async () => (await detail(book)).copy).toEqual({ purchased: '2024-05-03', price: '3300', currency: 'JPY', condition: 'NM', location: '书房 A3' })
  await page.goto(`${base}/album/${book.id}`)
  const shown = page.locator('.album-copy')
  await expect(shown).toContainText('2024年5月3日')
  await expect(shown).toContainText('3,300')
  await expect(page.locator('.album-kicker')).toContainText('有实体')
  await shown.scrollIntoViewIfNeeded()
  await shot('album')
})

await step('library', async () => {
  expect((await page.request.put(`${base}/api/albums/${stray.id}/copy`, { data: { purchased: '2025' }, headers: { Origin: base } })).status()).toBe(200)
  await page.goto(base)
  await choose(page.locator('.sort-pick .ui-select'), 'byPurchase')
  const names = page.locator('.acard-name')
  await expect(names.nth(0)).toHaveText('STRAY SHEEP')
  await expect(names.nth(1)).toHaveText('The Book')
  await page.getByRole('button', { name: '只看有实体的专辑' }).click()
  await expect(names).toHaveText(['STRAY SHEEP', 'The Book'])
  await shot('owned')
  await page.reload()
  await expect(names).toHaveCount(2) // remembered
  await page.getByRole('button', { name: '只看有实体的专辑' }).click()
  await expect.poll(() => names.count()).toBeGreaterThan(2)
})

await step('wishes', async () => {
  await page.route('**/api/wishes/releases?*', (r) =>
    r.fulfill({ json: { candidates: [{ id: 'x', title: 'only my railgun', artist: 'fripSide', date: '2009-11-04', country: 'JP', catalogNo: ['GNCV-0019'], formats: ['CD'], labels: [] }] } }),
  )
  await page.getByRole('link', { name: '想要的唱片' }).click()
  await expect(page.locator('.empty')).toBeVisible()
  await page.getByRole('button', { name: '添加唱片' }).click()
  await page.locator('.pick-search input').fill('GNCV-0019')
  await page.keyboard.press('Enter')
  await expect(page.locator('.rel-row')).toContainText('GNCV-0019')
  await shot('find')
  await page.getByRole('button', { name: '手动填写' }).click()
  const wish = page.locator('.wish-form')
  await wish.locator('input[name=title]').fill('only my railgun')
  await wish.locator('input[name=artist]').fill('fripSide')
  await wish.locator('.btn.primary').click()
  const rows = page.locator('.wish-list > li')
  await expect(rows).toHaveCount(1)
  await shot('wishes')
  await rows.getByRole('button', { name: '已买到' }).click()
  await page.locator('.wish-pick .rel-row', { hasText: 'only my railgun' }).first().click()
  await expect(rows).toHaveCount(0)
  await expect.poll(async () => (await detail(named('only my railgun'))).owned).toBe(true)
})

await step('clear', async () => {
  await page.goto(`${base}/album/${book.id}/edit`)
  await form.locator('input[name=owned]').uncheck()
  await form.locator('.btn.primary').click()
  await confirmYes(page)
  await expect.poll(async () => (await detail(book)).owned).toBeUndefined()
})

await step('phone', async () => {
  const phone = await page.context().browser().newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: 'zh-CN', storageState: await page.context().storageState(), serviceWorkers: 'block' })
  await phone.goto(base + '/wishes')
  await phone.locator('.page-title').waitFor()
  await phone.getByRole('button', { name: '添加唱片' }).tap()
  await phone.locator('.pick-modal').waitFor()
  await phone.waitForTimeout(500)
  await shot('phone', phone)
  await phone.close()
})
await finish()
