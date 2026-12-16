// Exercise the turntable against a real album and the same media clock as the lyrics.
import assert from 'node:assert/strict'
import { login, mockBooklet, mockLyrics, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
await mockLyrics(page)
await mockBooklet(page)
await login(page)
await page.locator('.acard').filter({ hasText: 'The Book' }).first().locator('.acard-art').click()
await page.click('.album-actions .btn.primary')
await page.click('.pb-art')
await page.waitForSelector('.lumina .stage:has-text("夜の街")')
await page.click('.style-btn')
await page.click('.sp-chip[data-style="vinyl"]')
await page.waitForSelector('.vn-keys')
await page.waitForSelector('.curtain', { state: 'hidden' })
page.setDefaultTimeout(6000)
const press = (name) => page.locator('.vn-deck').getByRole('button', { name, exact: true }).click()
const time = () => page.evaluate(() => window.__engine.audio.currentTime)
const paused = (expected) => page.waitForFunction((value) => window.__engine.audio.paused === value, expected)
const angle = () => page.locator('.vn-arm').evaluate(el => parseFloat(el.style.transform.slice(7)))

await step('playback', async () => {
  await page.evaluate(() => window.__engine.seek(54))
  await page.waitForSelector('.vn-line[aria-current=true] .vn-tr')
  await page.waitForSelector('.vn-line[aria-current=true] .vn-roman')
  await page.waitForTimeout(1200)
  await shot('playing')
  const displayed = await page.locator('.vn-progress input').evaluate(el => el.valueAsNumber)
  assert.ok(Math.abs(displayed - await time()) < 2, `stale progress ${displayed}`)
  await press('暂停')
  await paused(true)
  await page.waitForSelector('.vn-arm.lifted')
  await press('停止并回到开头')
  assert.equal(await time(), 0)
  await page.waitForFunction(() => parseFloat(document.querySelector('.vn-arm').style.transform.slice(7)) < 0.2)
  await shot('parked')
  await page.locator('.vn-progress input').click()
  assert.ok(Math.abs((await time()) - 261 / 2) < 2)
  await page.waitForSelector('.vn-line[data-line="32"][aria-current=true]')
  await page.waitForFunction(() => parseFloat(document.querySelector('.vn-arm').style.transform.slice(7)) > 42)
  const before = await angle()
  assert.ok(before > 40 && before < 49)
  await page.locator('.vn-line[data-line="33"]').click()
  await paused(false)
  assert.ok(Math.abs((await time()) - 132) < 1)
})

await step('cue', async () => {
  await page.evaluate(() => { window.__engine.pause(); window.__engine.seek(120) })
  await paused(true)
  await page.waitForTimeout(1100)
  const head = await page.locator('.vn-head').boundingBox()
  const x = head.x + head.width / 2
  const y = head.y + head.height / 2
  const before = await time()
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 24, y - 24, { steps: 6 })
  await page.mouse.up()
  assert.ok((await time()) > before + 30)
  await paused(true)
  await press('播放')
  await paused(false)
})

await step('amplifier', async () => {
  const dial = await page.locator('.vn-panel .hf-dial').boundingBox()
  await page.mouse.click(dial.x + dial.width / 2, dial.y + 4)
  const volume = () => page.evaluate(() => window.__engine.volume)
  assert.ok(Math.abs((await volume()) - 0.5) < 0.02)
  await press('静音')
  assert.equal(await volume(), 0)
  await press('静音')
  assert.ok(Math.abs((await volume()) - 0.5) < 0.02)
})

await step('booklet', async () => {
  await page.keyboard.press('b')
  await page.waitForSelector('.bk.embedded')
  await page.waitForSelector('.dock-center')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.bk.embedded', { state: 'detached' })
  await page.waitForSelector('.deck-tools')
})

await step('reduced-motion', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForSelector('.stage[data-still=true]')
  const rotation = () => page.locator('.vn-cut').evaluate(el => el.style.transform)
  const previous = await rotation()
  await page.waitForTimeout(280)
  assert.equal(await rotation(), previous)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
})

await page.evaluate(() => { window.__engine.pause(); window.__engine.seek(89) })
for (const [width, height] of [[1280, 720], [390, 844], [320, 568], [844, 390], [768, 1024]]) {
  await step(`${width}x${height}`, async () => {
    await page.setViewportSize({ width, height })
    await page.mouse.move(10, 20)
    await page.waitForTimeout(850)
    await shot(`vinyl-${width}x${height}`)
    const [deck, sheet, dock, scroll, line] = await Promise.all(
      ['.vn-deck', '.vn-sheet', '.dock', '.vn-scroll', '.vn-line[aria-current=true]'].map(s => page.locator(s).boundingBox()),
    )
    for (const box of [deck, sheet]) {
      assert.ok(box.y >= 0 && box.x >= 0 && box.x + box.width <= width && box.y + box.height <= dock.y)
    }
    assert.ok(line.y >= scroll.y - 1 && line.y + line.height <= scroll.y + scroll.height + 1)
  })
}

await step('without lyrics', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.route(/\/api\/songs\/[^/]+\/lyrics$/, (route) => route.fulfill({ json: { found: false } }))
  await press('下一首')
  await page.waitForSelector('.vn-title:has-text("群青")')
  await page.waitForSelector('.vn-catalog:has-text("TRACK 02")')
  await page.waitForSelector('.vn-scroll .nl-hint')
  await page.waitForTimeout(900)
  await shot('without-lyrics')
})

await finish()
