// The artists page with the performers of songs on others' albums, one artist's
// names merged and split again, and albums sorted both ways. Run against the
// library of gen-test-library.py --names (scripts/e2e.sh). Edits Liner data.
import { expect } from '@playwright/test'
import { base, choose, login, start } from './lib.mjs'

const { page, open, step, shot, finish } = await start()
await login(page)
const cards = page.locator('.artist-name')
const albums = page.locator('.acard-name')
const card = (name) => page.locator('.artist-card').filter({ has: page.getByText(name, { exact: true }) })
const title = page.locator('.artist-hero h1')

await step('sort', async () => {
  await choose(page.locator('.sort-pick .ui-select'), 'byReleaseDate')
  await expect(albums).toHaveText(['Compilation', 'Alpha', 'Beta'])
  await page.click('.sort-order')
  await expect(albums).toHaveText(['Beta', 'Alpha', 'Compilation'])
  await choose(page.locator('.sort-pick .ui-select'), 'alphabeticalByName')
  await expect(albums).toHaveText(['Alpha', 'Beta', 'Compilation'])
  await page.click('.sort-order')
  await expect(albums).toHaveText(['Compilation', 'Beta', 'Alpha'])
  await shot('sorted')
  // each sort keeps its direction
  await page.reload()
  await expect(albums).toHaveText(['Compilation', 'Beta', 'Alpha'])
  await choose(page.locator('.sort-pick .ui-select'), 'byReleaseDate')
  await expect(albums).toHaveText(['Beta', 'Alpha', 'Compilation'])
})

await step('song-artists', async () => {
  // the performers are known once the library was read
  await expect.poll(async () => (await (await page.request.get(base + '/api/artists')).json()).artists.length).toBe(5)
  await page.goto(base + '/artists')
  await expect(cards).toHaveText(['Guest Singer', 'majiko', 'majiko (まじ娘)', 'Various Artists', 'まじ娘'])
  await expect(card('Guest Singer')).toContainText('1 首歌曲')
  await shot('artists')
  await page.getByRole('switch', { name: '仅专辑艺术家' }).click()
  await expect(cards).toHaveText(['majiko', 'Various Artists', 'まじ娘'])
  await page.reload()
  await expect(cards).toHaveCount(3)
  await page.getByRole('switch', { name: '仅专辑艺术家' }).click()
  await card('Guest Singer').click()
  await expect(title).toHaveText('Guest Singer')
  await expect(page.locator('.song-row-title')).toHaveText(['Four'])
  await shot('song-artist')
})

await step('merge', async () => {
  await page.goto(base + '/artists')
  await page.click('.artists-head button:has-text("合并艺术家")')
  const filter = page.locator('.artists-head .input')
  // beside the names picked, in view however far down the list
  const search = page.locator('.merge-bar .input')
  await expect(filter).toHaveCount(0)
  await search.fill('majiko')
  await card('majiko').click()
  await card('majiko (まじ娘)').click()
  await search.fill('まじ娘')
  await card('まじ娘').click()
  await expect(page.locator('.name-chip.on')).toHaveText('majiko')
  await shot('merging')
  await page.click('.merge-bar .btn.primary')
  await expect(page.locator('.merge-bar')).toHaveCount(0)
  // still found by the other name
  await expect(cards).toHaveText(['majiko'])
  await filter.fill('')
  await expect(cards).toHaveText(['Guest Singer', 'majiko', 'Various Artists'])
  await card('majiko').click()
  await expect(title).toHaveText('majiko')
  await expect(page.locator('.agrid > *')).toHaveCount(2)
  await expect(page.locator('.song-row-title')).toHaveText(['Three'])
  await shot('merged')
  // both albums, one at a time in the track list
  const listed = page.locator('.q-title')
  await page.locator('.album-actions button', { hasText: '播放全部' }).click()
  await page.locator('.pb-right [aria-label="曲目列表"]').click()
  await expect(listed).toHaveText(['One'])
  await page.locator('.pb-controls [aria-label="下一首"]').click()
  await expect(listed).toHaveText(['Two'])
  await page.reload() // goes on where it was
  await page.locator('.pb-controls [aria-label="上一首"]').click()
  await expect(page.locator('.pb-title')).toHaveText(['One']) // a list: two while they cross-fade
  await page.locator('.album-actions button', { hasText: '随机' }).click()
  await expect(page.locator('.pb-title')).toHaveText([/One|Two/])
  // an album still says the name it was released under, and leads to the artist
  await page.locator('.agrid').getByText('Beta').click()
  await expect(page.locator('.album-artist')).toHaveText('まじ娘')
  await page.click('.album-artist a')
  await expect(title).toHaveText('majiko')
})

await step('names', async () => {
  await page.getByRole('button', { name: '以 まじ娘 为主要名字', exact: true }).click()
  await expect(title).toHaveText('まじ娘')
  await expect(page.locator('.agrid > *')).toHaveCount(2)
  await page.getByRole('button', { name: '取消合并 majiko', exact: true }).click()
  await expect(page.locator('.name-chip')).toHaveCount(1)
  await expect(page.locator('.agrid > *')).toHaveCount(1)
  await page.goto(base + '/artists')
  await expect(cards).toHaveText(['Guest Singer', 'majiko', 'Various Artists', 'まじ娘'])
})

await step('phone', async () => {
  const phone = await open({ width: 390, height: 844 })
  await login(phone)
  await phone.click('.sort-button')
  await phone.locator('.mobile-sheet .seg button', { hasText: '升序' }).click()
  await phone.waitForTimeout(400)
  await shot('phone-sort', phone)
  await phone.locator('.sheet-action', { hasText: '专辑名' }).click()
  await expect(phone.locator('.acard-name').first()).toHaveText('Alpha')
  await phone.goto(base + '/artists')
  await phone.click('.artists-head button:has-text("合并艺术家")')
  await phone.locator('.artist-card').nth(1).click()
  await phone.locator('.artist-card').nth(3).click()
  await phone.waitForTimeout(600)
  await shot('phone-merge', phone)
  const over = await phone.locator('#main-scroll').evaluate((e) => e.scrollWidth - e.clientWidth)
  expect(over).toBeLessThan(2)
})
await finish()
