// Now Playing's control bar on the desktop, at several window widths, and the
// card style filling the page once the bar is hidden.
//   LINER_PASS=... node e2e/dock.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { login, mockBooklet, mockLyrics, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
await mockLyrics(page)
await mockBooklet(page)
await login(page)
await page.click('.acard-art >> nth=0')
await page.waitForSelector('.album-sleeve')
await page.waitForTimeout(1200)
await page.click('.album-actions .btn.primary')
await page.waitForTimeout(1200)
await page.click('.pb-art')
await page.waitForSelector('.lumina .stage:has-text("夜の街")')
await page.keyboard.press('3')
await page.waitForSelector('.st-spotify')
await page.evaluate(() => window.__engine.seek(32))

page.setDefaultTimeout(10000)
const box = (sel) => page.locator(sel).boundingBox()
const wake = async () => {
  await page.mouse.move(400, 200)
  await page.mouse.move(420, 220)
  await page.waitForFunction(() => !document.querySelector('.app.idle'))
}
// labels move from title to data-tip while the mouse is over a button
const button = (label) => page.locator(`.dock [aria-label="${label}"]`)

for (const [width, height] of [[1920, 1080], [1440, 900], [1100, 720], [900, 700]]) {
  await step(`${width}`, async () => {
    await page.setViewportSize({ width, height })
    await wake()
    await page.waitForTimeout(700)
    await shot(`dock-${width}`)
    // nothing on the bar overlaps or leaves it
    const [dock, left, center, right, bar] = await Promise.all(['.dock', '.dock-track', '.dock-center', '.dock-right', '.tl-bar'].map(box))
    assert.ok(left.x + left.width <= center.x && center.x + center.width <= right.x)
    assert.ok(right.x + right.width <= dock.x + dock.width && dock.x >= 0 && dock.x + dock.width <= width)
    assert.ok(bar.width >= 200, `seek bar ${bar.width}`)
    const last = await box('.dock-right > :last-child')
    assert.ok(last.x + last.width <= dock.x + dock.width)
    const card = await box('.sp-lyrics-card')
    assert.ok(card.y + card.height <= dock.y)
  })
}
await page.setViewportSize({ width: 1440, height: 900 })

await step('transport', async () => {
  await wake()
  await button('随机播放').click()
  assert.equal(await button('随机播放').getAttribute('aria-pressed'), 'true')
  await button('随机播放').click()
  await button('循环模式').click()
  assert.equal(await button('循环模式').getAttribute('aria-pressed'), 'true')
  await button('循环模式').click()
  await button('循环模式').click()
})

await step('seek', async () => {
  await page.evaluate(() => window.__engine.pause())
  await page.waitForTimeout(500) // the clock settles
  const b = await box('.tl-bar')
  const at = () => page.evaluate(() => window.__engine.mediaTime)
  const before = await at()
  await page.mouse.move(b.x + 20, b.y + b.height / 2)
  await page.mouse.down()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  assert.ok(Math.abs((await at()) - before) < 0.5) // still a preview
  await page.waitForTimeout(300)
  await shot('seek')
  const tip = await box('.tl-tip')
  assert.ok(tip.y + tip.height <= (await box('.dock-btns')).y)
  await page.mouse.up()
  const total = await page.evaluate(() => window.__engine.audio.duration)
  assert.ok(Math.abs((await at()) - total / 2) < 2)
  // shortcuts still work after a click on the bar
  const middle = await at()
  await page.keyboard.press('ArrowRight')
  assert.ok(Math.abs((await at()) - middle - 5) < 0.5)
})

await step('volume', async () => {
  const volume = () => page.evaluate(() => window.__engine.audio.volume)
  await page.locator('.vol').hover()
  await page.locator('.vol input').fill('0.4')
  await shot('volume')
  const set = await page.locator('.vol input').inputValue()
  await button('静音').click()
  assert.equal(await page.locator('.vol input').inputValue(), '0')
  await button('静音').click()
  assert.equal(await page.locator('.vol input').inputValue(), set)
  assert.ok((await volume()) > 0)
  await wake()
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.vol-slider')).visibility === 'hidden')
})

await step('offset', async () => {
  await page.click('.offset > .ib')
  await page.click('.dock-pop [aria-label="+0.1s"]')
  assert.equal(await page.locator('.dock-pop output').textContent(), '+0.10s')
  await page.waitForTimeout(300)
  await shot('offset')
  await page.click('.dock-pop [aria-label="清除个人偏移"]')
  assert.equal(await page.locator('.dock-pop output').textContent(), '0.00s')
  // Escape closes only the popover
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.dock-pop').count(), 0)
  assert.equal(await page.locator('.np').count(), 1)
})

await step('idle', async () => {
  await page.evaluate(() => window.__engine.play())
  // resting on the bar keeps it
  await page.hover('.dock-btns')
  await page.waitForTimeout(4000)
  assert.equal(await page.locator('.app.idle').count(), 0)
  await wake()
  await page.waitForSelector('.app.idle', { timeout: 6000 })
  await page.waitForTimeout(900)
  await shot('card-idle')
  const full = await box('.sp-lyrics-card')
  assert.equal(Math.round(full.y + full.height), 880)
  await wake()
  await page.waitForTimeout(900)
  const card = await box('.sp-lyrics-card')
  assert.ok(card.y + card.height <= (await box('.dock')).y)
})
await finish()
