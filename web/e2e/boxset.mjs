// Box sets in the cabinet: packing albums into one, its card, the box after a
// reload, taking a case out of it and playing it, printing a picture on it,
// moving, filtering and taking the box apart. Leaves the cabinet arranged but without a box.
//   LINER_PASS=... node e2e/boxset.mjs out/   (see lib.mjs)
import { strict as assert } from 'node:assert'
import { base, confirmYes, login, start } from './lib.mjs'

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
await step('picture', async () => {
  // gold stars on navy, twice as wide as what fits on the box
  const print = Buffer.from(await page.evaluate(() => {
    const c = Object.assign(document.createElement('canvas'), { width: 1600, height: 1200 })
    const g = c.getContext('2d')
    g.fillStyle = '#14224d'
    g.fillRect(0, 0, 1600, 1200)
    g.strokeStyle = g.fillStyle = '#e4b95a'
    g.lineWidth = 10
    g.textAlign = 'center'
    for (let x = 0; x < 9; x++) for (let y = 0; y < 7; y++) {
      g.font = `${(x + y) % 2 ? 60 : 110}px serif`
      g.fillText('★', 80 + x * 180, 130 + y * 180)
    }
    g.strokeRect(20, 20, 1560, 1160)
    return c.toDataURL('image/png').split(',')[1]
  }), 'base64')
  const stored = async () => (await get('/api/shelf')).boxes[0]
  const [w, h] = await page.$eval(`[data-spine="${box.id}"]`, (e) => [e.offsetWidth, e.offsetHeight])
  await arrange(async () => {
    await page.click(`[data-spine="${box.id}"]`)
    await page.locator('.bx-picture input').setInputFiles({ name: 'box.png', mimeType: 'image/png', buffer: print })
    await page.waitForSelector('.crop-apply:enabled')
    await page.waitForTimeout(400)
    await shot('05-crop')
    const frame = await page.locator('.reactEasyCrop_CropArea').boundingBox()
    assert.ok(Math.abs(frame.width / frame.height - w / h) < 0.03, `the frame has the shape of the box: ${frame.width}x${frame.height} for ${w}x${h}`)
    await page.click('.crop-apply')
    await page.waitForSelector('.bx-picture img')
    await page.waitForTimeout(600)
    await shot('06-picture')
    const first = await stored()
    assert.ok(first.image && first.original)
    assert.ok(await page.locator('.bx-thumb').first().isDisabled(), 'no cover to choose while it has a picture')
    // another part of the same scan
    await page.click('.bx-picture button[aria-label="重新裁切图案"]')
    await page.waitForSelector('.crop-apply:enabled')
    await page.waitForTimeout(400)
    await page.keyboard.press('Escape')
    await page.waitForSelector('.cropper', { state: 'detached' })
    assert.equal(await page.locator('.bx-editor').count(), 1, 'the card is still there')
    await page.click('.bx-picture button[aria-label="重新裁切图案"]')
    await page.waitForSelector('.crop-apply:enabled')
    await page.waitForTimeout(400)
    await page.click('.crop-apply')
    await page.waitForFunction((url) => !document.querySelector('.bx-picture img').src.includes(url + '?'), first.image)
    const again = await stored()
    assert.equal(again.original, first.original)
    await page.keyboard.press('Escape')
  })
  await cabinet()
  box = await stored()
  assert.ok((await page.getAttribute(`[data-spine="${box.id}"] img`, 'src')).startsWith(box.image + '?size='))
  await shot('07-shelf')
  await page.click(`[data-spine="${box.id}"]`)
  await page.waitForTimeout(380)
  await shot('08-lid')
  await page.waitForSelector('.bx-box.open')
  await page.waitForTimeout(1000)
  await shot('09-open')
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
  await shot('10-lyrics')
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
    // its picture goes with it, so that is asked first
    await page.click('.bx-editor button:has-text("拆掉套装盒")')
    await page.waitForSelector('.confirm-modal')
    await page.waitForTimeout(400)
    await shot('11-ask')
    const covered = await page.$eval('.confirm-modal', (el) => {
      const r = el.getBoundingClientRect()
      return [0.1, 0.3, 0.5, 0.7, 0.9].filter((x) => !el.contains(document.elementFromPoint(r.x + r.width * x, r.y + r.height / 2)))
    })
    assert.deepEqual(covered, [], 'the question is not behind the card')
    await page.click('.confirm-actions .btn >> nth=0')
    await page.waitForSelector('.confirm-modal', { state: 'detached' })
    assert.equal((await get('/api/shelf')).boxes.length, 1, 'not taken apart after all')
    await page.click('.bx-editor button:has-text("拆掉套装盒")')
    await confirmYes(page)
    await page.waitForSelector('.bx-editor', { state: 'detached' })
    await page.waitForTimeout(500)
  })
  const at = before.indexOf(box.id)
  assert.deepEqual(await spines(), [...before.slice(0, at), ...box.albums, ...before.slice(at + 1)])
  assert.deepEqual((await get('/api/shelf')).boxes, [])
  assert.equal((await page.request.get(base + box.image + '?size=256')).status(), 404, 'its picture is gone too')
  await shot('12-unpacked')
})
await finish()
