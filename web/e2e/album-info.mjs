// What an editor says about an album: the year it first came out and the release
// date of the edition, either of which the library is sorted by, that it has no physical edition, and the colours of the library's
// own cover for generated sheets. Edits Liner data.
import { expect } from '@playwright/test'
import { base, choose, login, start } from './lib.mjs'

const { page, errors, step, shot, finish } = await start()
await login(page)
const names = page.locator('.acard-name')
const sort = page.locator('.sort-pick .ui-select')
const { albums } = await (await page.request.get(base + '/api/albums?type=alphabeticalByName&size=500')).json()
const named = (name) => albums.find((a) => a.name === name)
const detail = async (a) => (await page.request.get(base + '/api/albums/' + a.id)).json()
const edit = async (a) => {
  await page.goto(`${base}/album/${a.id}/edit`)
  await page.waitForSelector('#ed-meta input[name=releaseDate]')
}
const saveInfo = () => page.locator('#ed-meta .btn.primary').click()
const order = async () => {
  await expect(names.first()).toBeVisible()
  return names.allTextContents()
}
const book = named('The Book') // 2021
const stray = named('STRAY SHEEP') // 2020
const railgun = named('only my railgun') // 2009

const dates = async (a) => {
  const d = await detail(a)
  return [d.year, d.releaseDate]
}
const kicker = async (a) => {
  await page.goto(`${base}/album/${a.id}`)
  await page.waitForSelector('.album-kicker span')
  return page.locator('.album-kicker')
}

await step('date', async () => {
  await edit(railgun)
  const date = page.locator('#ed-meta input[name=releaseDate]')
  const year = page.locator('#ed-meta input[name=year]')
  // the files know a year, which is not a release date
  await expect(year).toHaveAttribute('placeholder', '2009')
  await expect(date).toHaveAttribute('placeholder', 'YYYY-MM-DD')
  // a day that does not exist is refused, and stays to be corrected; so is half a year
  const refused = async (text) => {
    await saveInfo()
    await expect(page.getByText(text).first()).toBeVisible()
    // the browser logs the refusal
    await expect.poll(() => errors.findIndex((e) => e.includes('status of 400'))).toBeGreaterThanOrEqual(0)
    errors.splice(errors.findIndex((e) => e.includes('status of 400')), 1)
  }
  await date.fill('2021-02-30')
  await refused('发行日期的格式应为')
  await expect(date).toHaveValue('2021-02-30')
  await date.fill('')
  await year.fill('20x')
  await expect(year).toHaveValue('20')
  await refused('年份应为四位数字')
  expect(await dates(railgun)).toEqual([2009, undefined])

  // the date of a reissue leaves the year alone, and both are shown
  await year.fill('')
  await date.fill('2021.1.6')
  await saveInfo()
  await expect(date).toHaveValue('2021-01-06')
  await expect(year).toHaveValue('')
  expect(await dates(railgun)).toEqual([2009, '2021-01-06'])
  await expect(await kicker(railgun)).toContainText('2009 · 2021年1月6日发行')
  await shot('reissue')

  // of the same year, the date says it all
  await edit(railgun)
  await year.fill('2021')
  await shot('date')
  await saveInfo()
  await expect.poll(() => dates(railgun)).toEqual([2021, '2021-01-06'])
  await expect(year).toHaveValue('2021')
  const line = await kicker(railgun)
  await expect(line).toContainText('2021年1月6日')
  await expect(line).not.toContainText('发行')
  await expect(await kicker(stray)).toContainText('2020')
})

await step('sort', async () => {
  const put = (a, data) => page.request.put(`${base}/api/albums/${a.id}/meta`, { data })
  await put(railgun, { year: 0 }) // 2009, released in 2021
  await page.goto(base)
  const at = async (a) => (await order()).indexOf(a.name)
  const inOrder = (...list) =>
    expect.poll(async () => {
      const places = await Promise.all(list.map(at))
      return places[0] >= 0 && places.every((p, i) => !i || places[i - 1] < p)
    }).toBe(true)
  await choose(sort, 'byReleaseDate')
  // the newest first, and the day after the bare year of the same year
  await inOrder(railgun, book, stray)
  await shot('sorted')
  await page.click('.sort-order')
  await inOrder(stray, book, railgun)
  // by year the reissue is as old as the album
  await choose(sort, 'byYear')
  await inOrder(book, stray, railgun)
  await shot('sorted-year')
  await page.click('.sort-order')
  await inOrder(railgun, stray, book)
  // moved by a correction, it is in its new place on coming back
  await page.locator('.acard').filter({ has: page.getByText(stray.name, { exact: true }) }).locator('.acard-art').click()
  await page.waitForSelector('.album-title')
  await put(stray, { year: 1985 })
  await page.goBack()
  await expect(names.first()).toHaveText(stray.name)
  await put(stray, { year: 0 })
})

await step('digital', async () => {
  await edit(book)
  await page.locator('#ed-meta input[name=digital]').check()
  await saveInfo()
  await expect.poll(async () => (await detail(book)).digital).toBe(true)
  await page.goto(`${base}/album/${book.id}`)
  await expect(page.locator('.album-kicker')).toContainText('网络专辑')
  await shot('digital')
  await page.goto(base)
  await expect(page.locator('.acard .digital-mark')).toHaveCount(1)
})

await step('cabinet', async () => {
  const spine = (a) => page.locator(`[data-spine="${a.id}"]`)
  const pick = page.locator('.cabinet-head [aria-label="发行形式"]')
  await page.goto(base + '/cabinet')
  await expect(spine(book)).toBeVisible()
  await expect(spine(stray)).toBeVisible()
  await choose(pick, 'physical')
  await expect(spine(book)).toHaveCount(0)
  await expect(spine(stray)).toBeVisible()
  await shot('cabinet-physical')
  await choose(pick, 'digital')
  await expect(spine(stray)).toHaveCount(0)
  await expect(spine(book)).toBeVisible()
  // remembered, but an album asked for by its page is always found
  await page.reload()
  await expect(spine(stray)).toHaveCount(0)
  await expect(spine(book)).toBeVisible()
  await page.goto(`${base}/cabinet?open=${stray.id}`)
  await page.waitForSelector('.cv-title')
  await expect(page.locator('.cv-title')).toHaveText(stray.name)
})

await step('cover-colours', async () => {
  // an album without any cover has none to offer
  await edit(railgun)
  await expect(page.locator('#ed-pack').getByText('上传封面后可用')).toBeVisible()
  await expect(page.locator('#ed-pack').getByText('封面深色', { exact: true })).toHaveCount(0)

  expect((await detail(stray)).packaging?.coverSwatches).toBeUndefined()
  await edit(stray)
  const pack = page.locator('#ed-pack')
  const light = pack.getByText('封面浅色', { exact: true })
  const dark = pack.getByText('封面深色', { exact: true })
  await expect(light).toBeVisible()
  await expect(pack.getByText('上传封面后可用')).toHaveCount(0)
  await dark.click()
  await expect.poll(async () => (await detail(stray)).packaging?.artworkPalette).toBe('coverDark')
  const saved = (await detail(stray)).packaging.coverSwatches
  expect(saved).toHaveLength(3)
  // the generated back insert is printed in the darkest of them
  const darkest = [...saved].sort((a, b) => parseInt(a.slice(1, 3), 16) - parseInt(b.slice(1, 3), 16))[0]
  await expect.poll(() => page.locator('[data-panel=back] img').getAttribute('src')).toContain(encodeURIComponent(darkest))
  await shot('cover-colours')
  // the print styles made from the cover read the library's as well
  await choose(pack.locator('[aria-label="纸品风格"]'), 'halftone')
  await expect.poll(() => page.locator('[data-panel=back] img').getAttribute('src')).toContain('data-screen')
  await shot('halftone')

  // an uploaded cover brings its own colours, and takes them along when it goes
  const red = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = c.height = 300
    const g = c.getContext('2d')
    g.fillStyle = '#d01020'
    g.fillRect(0, 0, 300, 300)
    return c.toDataURL('image/png').split(',')[1]
  })
  await page.locator('.ed-sheet[data-sheet=cover] input[type=file]').setInputFiles({ name: 'red.png', mimeType: 'image/png', buffer: Buffer.from(red, 'base64') })
  await page.click('.cropper .crop-apply:not([disabled])')
  await expect.poll(async () => (await detail(stray)).packaging.coverSwatches[0]).toBe('#d01020')
  await page.locator('.ed-sheet[data-sheet=cover] .ed-panel-state button').first().click()
  await expect.poll(async () => (await detail(stray)).packaging.coverSwatches).toEqual(saved)
})

// Packaging is saved whole and a moment later: a change that is saved at once
// meanwhile must not be undone by it.
await step('saves-in-a-row', async () => {
  await edit(railgun)
  await expect(page.locator('.ed-sheet[data-sheet=obi] .ed-check input')).not.toBeChecked()
  await page.evaluate(() => {
    document.querySelector('#ed-pack .ed-swatch:last-of-type').click()
    document.querySelector('.ed-sheet[data-sheet=obi] .ed-check input').click()
  })
  await expect.poll(async () => (await detail(railgun)).packaging?.obiEnabled).toBe(true)
  await page.waitForTimeout(800) // the save that waited would have come by now
  const p = (await detail(railgun)).packaging
  expect(p.obiEnabled).toBe(true)
  expect(p.artworkPalette).toBeTruthy()
})

await finish()
