// The listening history: a case is taken out of the cabinet, opened, its
// booklet read and turned round in 360°; a song plays past the 30 seconds that
// make a play, the next is skipped. The Listening page then shows them, and a
// play cut off by reloading the page is sent when it starts again.
//   LINER_PASS=... node e2e/stats.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { base, login, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
await login(page)

const stats = () =>
  page.evaluate(async () => {
    const r = await fetch('/api/stats?tz=' + encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone))
    return r.json()
  })
/** what the page would send when closing, sent now */
const send = async () => {
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')))
  await page.waitForFunction(() => {
    const o = JSON.parse(localStorage.getItem('liner.history.outbox') ?? '{"plays":[],"looks":[]}')
    return o.plays.length + o.looks.length === 0
  }, null, { timeout: 10000 })
}

await step('empty', async () => {
  await page.click('.nav-link:has-text("听歌档案")')
  await page.waitForSelector('.st-hello, .st-tiles')
  await page.waitForTimeout(1500)
  await shot('01-empty')
})

let album
await step('handle-case', async () => {
  await page.click('.nav-link:has-text("唱片柜")')
  await page.waitForSelector('.spine', { timeout: 20000 })
  await page.waitForTimeout(800)
  album = await page.locator('.spine').first().getAttribute('data-spine')
  await page.click('.spine >> nth=0')
  await page.waitForTimeout(3000) // flies out and opens on its own: not an "open"
  await page.click('.cv-views button:has-text("正面")')
  await page.waitForTimeout(1200)
  await page.click('.cv-views button:has-text("打开")')
  await page.waitForTimeout(1200)
  // the booklet: one page turned
  await page.click('.cv-actions .btn:has-text("歌词本")')
  await page.waitForSelector('.bk')
  await page.waitForTimeout(800)
  await page.click('.bk-nav button[aria-label="下一页"]')
  await page.waitForTimeout(1500)
  await page.click('.bk-close')
  await page.waitForSelector('.bk', { state: 'detached' })
  // the 360° view
  await page.click('.cv-views button:has-text("360")')
  await page.waitForTimeout(800)
  await page.click('button:is([title="打开全屏 360° 检视台"], [data-tip="打开全屏 360° 检视台"])')
  await page.waitForSelector('.ci-stage-wrap')
  await page.waitForTimeout(1500)
  await page.keyboard.press('Escape')
  await page.waitForSelector('.ci-stage-wrap', { state: 'detached' })
})

await step('play', async () => {
  await page.click('.cv-actions .btn.primary')
  // a play counts after 30 seconds
  await page.waitForFunction(() => window.__engine.audio.currentTime > 33, null, { timeout: 60000 })
  await page.click('.cv-tracks li >> nth=1')
  await page.waitForTimeout(3500)
  await shot('02-second-song')
  await send()
  const s = await stats()
  assert.equal(s.totals.plays, 1, 'one counted play')
  assert.equal(s.totals.skips, 1, 'the second song so far is a skip')
  assert.equal(s.recent[1].source, 'cabinet')
  assert.ok(s.totals.seconds > 33, `heard ${s.totals.seconds}`)
  assert.deepEqual(
    { pulls: s.looks.pulls, opens: s.looks.opens, booklets: s.looks.booklets, inspects: s.looks.inspects },
    { pulls: 1, opens: 1, booklets: 1, inspects: 1 },
  )
  assert.ok(s.looks.pages >= 1, 'a page turned')
  assert.ok(s.looks.bookletSeconds >= 1, 'booklet time')
  assert.equal(s.handled[0].album.id, album)
})

await step('reload', async () => {
  // the second song goes on; the page reloads: what was heard is kept
  await page.waitForTimeout(6000)
  await page.reload()
  await page.waitForSelector('.shell')
  await page.waitForTimeout(2500)
  const s = await stats()
  const second = s.recent[0]
  assert.ok(second.listened > 8, `second song heard ${second.listened}`)
  assert.equal(s.recent.length, 2, 'the same play, not a new one')
})

await step('page', async () => {
  await page.click('.nav-link:has-text("听歌档案")')
  await page.waitForSelector('.st-tiles .st-tile-value')
  await page.waitForSelector('.st-dust', { timeout: 20000 })
  await page.waitForTimeout(1800)
  const plays = await page.locator('.st-tile').nth(1).locator('.st-tile-value').textContent()
  assert.equal(plays.trim(), '1')
  await shot('03-page')
  await page.mouse.move(400, 300)
  await page.locator('.st-looks').scrollIntoViewIfNeeded()
  await page.waitForTimeout(600)
  await shot('04-looks')
  await page.locator('.st-dusty').scrollIntoViewIfNeeded()
  await page.waitForTimeout(600)
  await page.locator('.st-dust').first().hover()
  await page.waitForTimeout(800)
  await shot('05-dusty')
  await page.click('.seg button:has-text("今年")')
  await page.waitForSelector('.st-heat')
  await page.waitForTimeout(1200)
  await page.locator('.st-heat-cell.l4, .st-heat-cell.l3, .st-heat-cell.l2, .st-heat-cell.l1').first().hover()
  await page.waitForTimeout(400)
  await page.locator('.st-heat').scrollIntoViewIfNeeded()
  await shot('06-year')
})

await step('narrow', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(base + '/stats')
  await page.waitForSelector('.st-tiles .st-tile-value')
  await page.waitForTimeout(1500)
  await shot('07-phone')
})

await finish()
