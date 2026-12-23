// Box sets in the cabinet: packing albums into one, its card, the box after a
// reload, taking a case out of it and playing it, moving, filtering and taking
// the box apart. Leaves the cabinet arranged but without a box.
//   LINER_PASS=... node e2e/boxset.mjs out/   (see lib.mjs)
import { strict as assert } from 'node:assert'
import { base, login, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
await login(page)
const get = (path) => page.evaluate((p) => fetch(p).then((r) => r.json()), path)
const cabinet = async (query = '') => {
  await page.goto(base + '/cabinet' + query)
  await page.waitForSelector('.spine', { timeout: 20000 })
  await page.waitForTimeout(900)
}
const spines = () => page.$$eval('.shelf-row [data-spine]', (els) => els.map((e) => e.dataset.spine))
const arrange = async (fn) => {
  await page.click('button:has-text("整理唱片柜")')
  await fn()
  await page.click('button:has-text("完成整理")')
  await page.waitForTimeout(300)
}
const case_ = '.cv:not(.bx)'

const { albums } = await get('/api/albums?type=alphabeticalByName&size=50')
const id = (name) => albums.find((a) => a.name === name).id
const book = id('The Book')
const set = [book, id('STRAY SHEEP'), id('范特西')]
let box

await cabinet()
await step('pack', async () => {
  const before = await spines()
  await arrange(async () => {
    await page.click('button:has-text("批量移动")')
    const pack = page.locator('button:has-text("装进套装盒")')
    await page.click(`[data-spine="${set[0]}"]`)
    assert.ok(await pack.isDisabled(), 'one album is no set')
    for (const a of set.slice(1)) await page.click(`[data-spine="${a}"]`)
    await pack.click()
    await page.waitForSelector('.bx-editor')
    await page.keyboard.type('Three in One', { delay: 30 }) // over the suggested name
    // the last one goes first, and its cover on the box
    const last = page.locator('.bx-editor li').last()
    const name = await last.locator('span').textContent()
    await last.locator('.bx-thumb').click()
    await last.locator('button').nth(1).click()
    await page.locator('.bx-editor li').nth(1).locator('button').nth(1).click()
    assert.equal(await page.locator('.bx-editor li span').first().textContent(), name)
    await page.waitForTimeout(800) // a name is saved once typing pauses
    await shot('01-card')
    await page.keyboard.press('Escape')
  })
  const { boxes } = await get('/api/shelf')
  assert.equal(boxes.length, 1)
  box = boxes[0]
  assert.equal(box.name, 'Three in One')
  assert.deepEqual([...box.albums].sort(), [...set].sort())
  assert.equal(box.cover, box.albums[0], 'the chosen cover is that of the one moved to the front')
  assert.equal((await spines()).length, before.length - 2)
})
await step('open', async () => {
  await cabinet() // it is there again after a reload
  await shot('02-shelf')
  await page.click(`[data-spine="${box.id}"]`)
  await page.waitForSelector('.bx-box.open')
  await page.waitForTimeout(1000)
  assert.deepEqual(await page.$$eval('.bx-row [data-spine]', (els) => els.map((e) => e.dataset.spine)), box.albums)
  await shot('03-open')
  await page.click(`.bx-row [data-spine="${book}"]`)
  await page.waitForSelector(case_ + ' .cv-tracks .cv-name')
  await page.waitForTimeout(2400)
  await shot('04-case')
  // back into the box, and only then to the shelf
  await page.keyboard.press('Escape')
  await page.waitForSelector(case_, { state: 'detached' })
  assert.equal(await page.locator('.bx-box.open').count(), 1)
  await page.keyboard.press('Escape')
  await page.waitForSelector('.bx', { state: 'detached' })
})
await step('album-page', async () => {
  await cabinet('?open=' + encodeURIComponent(book))
  await page.waitForSelector(case_ + ' .cv-tracks .cv-name')
  assert.equal(await page.locator(case_ + ' .cv-title').textContent(), 'The Book')
  await page.waitForTimeout(1500)
  // only its own album plays; the lyrics wait until case and box are back
  await page.click(case_ + ' .cv-actions .btn.primary')
  await page.waitForSelector(case_ + ' .cv-actions button:has-text("暂停")')
  await page.waitForTimeout(600)
  await page.click('.pb-art')
  await page.waitForFunction(() => !document.querySelector('.cv'))
  await page.waitForTimeout(600)
  await shot('05-lyrics')
  await page.keyboard.press('Escape')
})
await step('move-and-filter', async () => {
  await cabinet()
  await arrange(async () => {
    const at = async (i) => page.locator('.shelf-row [data-spine]').nth(i).boundingBox()
    const all = await spines()
    const from = all.indexOf(box.id)
    const to = from === all.length - 1 ? 0 : all.length - 1
    const [a, b] = [await at(from), await at(to)]
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(a.x + a.width / 2 + 8, a.y + a.height / 2, { steps: 4 })
    await page.mouse.move(b.x + b.width / 2 + 2, b.y + b.height / 2, { steps: 12 })
    await page.waitForTimeout(250)
    await page.mouse.up()
    await page.waitForTimeout(700)
    assert.equal((await spines()).indexOf(box.id), to)
  })
  assert.deepEqual((await get('/api/shelf')).boxes, [box], 'moving it changes nothing in it')
  const order = await spines()
  await cabinet()
  assert.deepEqual(await spines(), order)
  await page.fill('.cab-search input', 'three in')
  await page.waitForTimeout(500)
  assert.deepEqual(await spines(), box.albums, 'found by the name of the box')
  await page.fill('.cab-search input', '')
})
await step('unpack', async () => {
  const before = await spines()
  await arrange(async () => {
    await page.click(`[data-spine="${box.id}"]`)
    await page.click('.bx-editor button:has-text("拆掉套装盒")')
    await page.waitForSelector('.bx-editor', { state: 'detached' })
    await page.waitForTimeout(500)
  })
  const at = before.indexOf(box.id)
  assert.deepEqual(await spines(), [...before.slice(0, at), ...box.albums, ...before.slice(at + 1)])
  assert.deepEqual((await get('/api/shelf')).boxes, [])
  await shot('06-unpacked')
})
await finish()
