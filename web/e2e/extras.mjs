// What comes with an album besides its booklet: a photo book to leaf through,
// cards and a lottery ticket to turn over. Edits Liner data.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { base, confirmYes, login, start } from './lib.mjs'

const { page, open, shot, step, finish } = await start()

/** a picture of coloured columns with a word on each */
const picture = async (name, width, height, ...columns) => {
  const data = await page.evaluate(
    ({ width, height, columns }) => {
      const c = document.createElement('canvas')
      c.width = width
      c.height = height
      const g = c.getContext('2d')
      columns.forEach(([colour, text], i) => {
        const w = width / columns.length
        g.fillStyle = colour
        g.fillRect(i * w, 0, w, height)
        g.fillStyle = '#fff'
        g.font = `bold ${Math.round(w / 6)}px sans-serif`
        g.fillText(text, i * w + w / 10, height / 2)
      })
      return c.toDataURL('image/png').split(',')[1]
    },
    { width, height, columns },
  )
  return { name, mimeType: 'image/png', buffer: Buffer.from(data, 'base64') }
}

await login(page)
const { albums } = await (await page.request.get(base + '/api/albums')).json()
const { id } = albums[0]
const extras = async () => (await (await page.request.get(`${base}/api/albums/${id}`)).json()).extras
const item = (kind) => page.locator(`.ed-extra-item[data-kind=${kind}]`)
const add = async (name, kind) => {
  await page.locator('.ed-extras-add button', { hasText: name }).click()
  await item(kind).waitFor()
}

await step('photo book', async () => {
  await page.goto(`${base}/album/${id}`)
  await page.waitForSelector('.album-page')
  assert.equal(await page.locator('button:has-text("附赠物料")').count(), 0, 'nothing to open yet')
  await page.goto(`${base}/album/${id}/edit`)
  await page.locator('#ed-extras').scrollIntoViewIfNeeded()
  await add('写真本', 'photobook')
  const book = item('photobook')
  await book.locator('input[placeholder^="名称"]').fill('Summer Photo Book')
  await book.locator('input[placeholder^="名称"]').blur()
  await expect.poll(async () => (await extras())[0].title).toBe('Summer Photo Book')
  // a single upright page, then a spread cut into two pages of that shape
  await book.locator('input[type=file]').setInputFiles([
    await picture('cover.png', 720, 1000, ['#883344', 'COVER']),
    await picture('spread.png', 1440, 1000, ['#225588', 'LEFT'], ['#228855', 'RIGHT']),
    await picture('last.png', 720, 1000, ['#775500', 'END']),
  ])
  for (const [name, folds] of [['cover.png', 0], ['spread.png', 1], ['last.png', 0]]) {
    await page.waitForSelector(`.cutter header p:text-is("${name}")`)
    await page.waitForTimeout(400)
    assert.equal(await page.locator('.cutter .cut-line.fold').count(), folds, name)
    if (folds) await shot('1-cut-spread')
    await page.click('.cutter .crop-apply')
  }
  await page.waitForSelector('.cutter', { state: 'detached' })
  await expect.poll(async () => (await extras())[0].pages.length).toBe(4)
  for (const p of (await extras())[0].pages) assert.ok(Math.abs(p.width / p.height - 0.72) < 0.03, `${p.width}x${p.height}`)
})

await step('cards and a ticket', async () => {
  await add('卡片', 'card')
  const card = item('card')
  // already cropped: uploaded as they are
  await card.locator('label:has-text("上传前裁切") input').uncheck()
  await card.locator('input[type=file]').setInputFiles([
    await picture('1f.png', 600, 900, ['#aa2266', 'FRONT 1']),
    await picture('1b.png', 600, 900, ['#334455', 'BACK 1']),
    await picture('2f.png', 600, 900, ['#2266aa', 'FRONT 2']),
  ])
  await expect.poll(async () => (await extras())[1].pages.length).toBe(3)
  assert.equal((await extras())[1].pages[0].width, 600, 'not cut')
  await expect(card).toContainText('1 正面')
  await expect(card).toContainText('1 背面')
  await expect(card).toContainText('2 正面')
  await add('抽选券', 'ticket')
  await item('ticket').locator('label:has-text("上传前裁切") input').uncheck()
  await item('ticket').locator('label:has-text("双面") input').click() // changes once it is saved
  await expect.poll(async () => (await extras())[2].singleSided).toBe(true)
  await item('ticket').locator('input[type=file]').setInputFiles([await picture('t.png', 1200, 500, ['#886611', 'TICKET'])])
  await expect.poll(async () => (await extras())[2].pages.length).toBe(1)
  await expect(item('ticket')).toContainText('序列号')
  // the ticket before the cards
  await item('ticket').locator('button[aria-label="上移"]').click()
  await expect.poll(async () => (await extras()).map((x) => x.kind)).toEqual(['photobook', 'ticket', 'card'])
  await page.waitForTimeout(1200)
  // the rows of pages stay inside their own card
  for (const kind of ['photobook', 'ticket', 'card']) {
    const [box, row] = [await item(kind).boundingBox(), await item(kind).locator('.ed-page').first().boundingBox()]
    assert.ok(row.y > box.y && row.y + row.height < box.y + box.height, kind)
  }
  await page.evaluate(() => document.querySelector('#ed-extras').scrollIntoView())
  await shot('2-editor')
  await card.evaluate((e) => e.scrollIntoView({ block: 'center' }))
  await page.waitForTimeout(500)
  await shot('2b-editor-cards')
  assert.equal((await (await page.request.get(`${base}/api/albums/${id}`)).json()).booklet.length, 0, 'none of it is in the booklet')
})

await step('look through them', async () => {
  await page.goto(`${base}/album/${id}`)
  await page.locator('.case-controls button:has-text("附赠物料 · 3")').click()
  const viewer = page.locator('.xv')
  await expect(viewer).toContainText('Summer Photo Book')
  await page.waitForTimeout(900)
  await shot('3-book-closed')
  const box = await viewer.locator('.bk-book').boundingBox()
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(1200)
  await shot('4-book-open')
  const leaf = await viewer.locator('.bk-book').boundingBox()
  assert.ok(leaf.y + leaf.height < 900 && box.y > 40, 'it fits')
  await viewer.locator('.xv-strip button', { hasText: '卡片' }).click()
  await page.waitForTimeout(900)
  await shot('5-card-front')
  const card = viewer.locator('.xv-card')
  const size = await viewer.locator('.xv-tilt').boundingBox()
  assert.ok(Math.abs(size.width / size.height - 2 / 3) < 0.02, JSON.stringify(size))
  await card.click()
  await page.waitForTimeout(250)
  await shot('5b-card-turning')
  await page.waitForTimeout(1300)
  await expect(card).toHaveAttribute('data-side', 'back')
  await shot('6-card-back')
  await page.keyboard.press('ArrowRight')
  await expect(viewer.locator('.bk-count')).toHaveText('2 / 2')
  await expect(card).toBeDisabled() // no picture of its back
  await viewer.locator('.xv-strip button', { hasText: '抽选券' }).click()
  await page.waitForTimeout(800)
  await shot('7-ticket')
  await page.keyboard.press('Escape')
  await expect(viewer).toHaveCount(0)
  await expect(page.locator('.album-page')).toBeVisible()
})

await step('from the cabinet', async () => {
  await page.click('button:has-text("在唱片柜中查看")')
  await page.waitForSelector('.cv')
  await page.waitForTimeout(2600)
  await page.locator('.cv button:has-text("附赠物料")').click()
  await page.waitForTimeout(700)
  await shot('8-cabinet')
  await page.keyboard.press('Escape')
  await expect(page.locator('.xv')).toHaveCount(0)
  await expect(page.locator('.cv')).toBeVisible() // only the viewer closed
})

await step('phone', async () => {
  const phone = await open({ width: 390, height: 844 })
  await login(phone)
  await phone.goto(`${base}/album/${id}`)
  await phone.locator('button[aria-label="附赠物料"]').click()
  await phone.waitForTimeout(900)
  await shot('9-phone-book', phone)
  await phone.locator('.xv-strip button', { hasText: '卡片' }).click()
  await phone.waitForTimeout(900)
  await shot('10-phone-card', phone)
  const off = await phone.evaluate(() => document.querySelector('.xv').scrollWidth - innerWidth)
  assert.ok(off <= 1, 'does not scroll sideways: ' + off)
  await phone.goto(`${base}/album/${id}/edit`)
  await phone.waitForSelector('.ed-sheet')
  await phone.evaluate(() => document.querySelector('#ed-extras').scrollIntoView())
  await phone.waitForTimeout(600)
  await shot('11-phone-editor', phone)
  await phone.close()
})

await step('delete', async () => {
  await page.goto(`${base}/album/${id}/edit`)
  await item('card').locator('button[aria-label="删除这件物料"]').click()
  await confirmYes(page)
  await expect(item('card')).toHaveCount(0)
  assert.deepEqual((await extras()).map((x) => x.kind), ['photobook', 'ticket'])
  // one page of the photo book
  await item('photobook').locator('.ed-page-del').last().click()
  await confirmYes(page)
  await expect.poll(async () => (await extras())[0].pages.length).toBe(3)
})

await finish()
