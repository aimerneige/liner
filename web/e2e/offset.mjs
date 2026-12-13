// Lyric timing: tap sync (Y) lines the lyrics up, can be undone, shows up in
// the editor's timing tab, and saving there moves it into the lyrics. The
// editor never saves one song's lyrics to another when playback moves on.
//   LINER_PASS=... node e2e/offset.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { login, mockLyrics, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
await mockLyrics(page)
const saves = []
await page.route(/\/api\/songs\/[^/]+\/lyrics$/, (route) => {
  if (route.request().method() !== 'PUT') return route.fallback()
  const body = route.request().postDataJSON()
  saves.push(body)
  return route.fulfill({ json: { ...body, found: true, stored: true, updatedAt: new Date().toISOString() } })
})
await login(page)
await page.click('.acard-art >> nth=0')
await page.waitForSelector('.album-sleeve')
await page.waitForTimeout(1200)
await page.click('.album-actions .btn.primary')
await page.waitForTimeout(1200)
await page.click('.pb-art')
await page.waitForSelector('.lumina .stage:has-text("夜の街")')
await page.waitForTimeout(800)

// The mock has a line every 4 s. Paused, so that lyric time stands still.
const personal = () =>
  page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('lumina-settings') ?? '{}').state?.settings.offsets ?? {})[0] ?? 0)
const engineOffset = () => page.evaluate(() => Math.round(window.__engine.offset * 1000))
const near = (a, b) => assert.ok(Math.abs(a - b) <= 30, `${a} is not about ${b}`)
const value = () => page.locator('.lp-offset-val').innerText()
await page.evaluate(() => {
  window.__engine.audio.pause()
  window.__engine.seek(7.4)
})
await page.waitForTimeout(400)

await step('tap', async () => {
  await page.keyboard.press('y')
  near(await personal(), 600)
  near(await page.evaluate(() => window.__engine.seek(7.4) ?? new Promise((r) => setTimeout(() => r(window.__engine.time * 1000), 200))), 8000)
  await page.keyboard.press('y') // already in time: stays
  near(await personal(), 600)
  await shot('tap')
})
await step('undo', async () => {
  await page.waitForTimeout(400)
  assert.equal(await page.locator('.toast-action').count(), 1) // one for both taps
  await page.click('.toast-action')
  assert.equal(await personal(), 0)
  assert.equal(await engineOffset(), 0)
  await page.waitForTimeout(400) // lyric time follows with the next frame
})
await step('clear', async () => {
  await page.keyboard.press('y')
  await page.keyboard.press('l')
  await page.click('.lp-tabs button:has-text("时间校准")')
  await page.waitForSelector('.lp-personal')
  assert.match(await value(), /^\+0\.[56]\ds/)
  await page.waitForTimeout(500)
  await shot('timing-tab')
  await page.click('.lp-personal button')
  assert.match(await value(), /^0\.00s/)
  assert.equal(await personal(), 0)
  assert.equal(await engineOffset(), 0)
  assert.ok(await page.locator('.lp-offset .lp-actions .btn').isDisabled())
})
await step('save', async () => {
  await page.waitForTimeout(400)
  await page.keyboard.press('y') // with the tab open
  await page.waitForSelector('.lp-personal')
  const ms = await personal()
  near(ms, 600)
  await page.click('.lp-offset .lp-actions .btn')
  await page.waitForSelector('.lp-personal', { state: 'detached' })
  assert.deepEqual(saves.map((s) => s.offsetMs), [ms])
  assert.equal(await personal(), 0)
  assert.equal(await engineOffset(), ms)
  // and back to zero
  await page.click('.lp-nudges button:has-text("归零")')
  await page.click('.lp-offset .lp-actions .btn')
  await page.waitForFunction(() => window.__engine.offset === 0)
  await page.waitForTimeout(300)
  assert.deepEqual(saves.map((s) => s.offsetMs), [ms, 0])
})

// The panel is open while the queue moves on: nothing may be saved to the
// wrong song. Each song gets lyrics of its own here.
await step('next song', async () => {
  const put = []
  await page.route(/\/api\/songs\/[^/]+\/lyrics$/, (route) => {
    const id = route.request().url().split('/').at(-2)
    if (route.request().method() === 'PUT') {
      const body = route.request().postDataJSON()
      put.push({ id, ...body })
      return route.fulfill({ json: { ...body, found: true, stored: true, updatedAt: new Date().toISOString() } })
    }
    return route.fulfill({ json: { found: true, stored: true, source: 'manual', format: 'lrc', content: `[00:01.00]words of ${id}`, offsetMs: 0, instrumental: false } })
  })
  const skip = () => page.evaluate(() => document.querySelector('.dock-btns button:last-child').click())
  const text = page.locator('.lp-edit textarea').first()
  const shown = async () => (await text.inputValue()).split('words of ')[1]

  // timing tab: follows, and saves the new song's own lyrics
  await skip()
  await page.waitForTimeout(1200)
  await page.click('.lp-nudges button:has-text("+0.5s")')
  await page.click('.lp-offset .lp-actions .btn')
  await page.waitForTimeout(400)
  assert.equal(put.length, 1)
  assert.equal(put[0].content, `[00:01.00]words of ${put[0].id}`)
  assert.equal(put[0].offsetMs, 500)

  // edit tab without changes: follows
  await page.click('.lp-tabs button:has-text("编辑 / 导入")')
  await page.waitForTimeout(600)
  const second = await shown()
  assert.equal(second, put[0].id)
  await skip()
  await page.waitForTimeout(1200)
  const third = await shown()
  assert.notEqual(third, second)

  // edit tab with changes: stays, saves to its own song, then follows
  await text.fill(`[00:01.00]edited\n[00:02.00]words of ${third}`)
  await skip()
  await page.waitForSelector('.lp-moved')
  await page.waitForTimeout(1200)
  assert.equal(await shown(), third)
  await shot('moved-on')
  await page.click('.lp-edit .lp-actions .btn.primary')
  await page.waitForSelector('.lp-moved', { state: 'detached' })
  await page.waitForTimeout(600)
  assert.equal(put.length, 2)
  assert.equal(put[1].id, third)
  assert.match(put[1].content, /edited/)
  const fourth = await shown()
  assert.notEqual(fourth, third)
  assert.ok(!(await page.locator('.lumina .stage').innerText()).includes('edited'))

  // discarding follows too
  await text.fill('[00:01.00]dropped')
  await skip()
  await page.click('.lp-moved button')
  await page.waitForTimeout(1200)
  assert.notEqual(await shown(), fourth)
  assert.doesNotMatch(await text.inputValue(), /dropped/)
  assert.equal(put.length, 2)
})

await finish()
