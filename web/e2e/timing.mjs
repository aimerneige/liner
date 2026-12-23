// The timing tab of the lyrics editor: tapping lines and words to the song,
// dragging on the waveform, splitting lines, saving. Run with scripts/e2e.sh
// against a throwaway library.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { base, choose, confirmYes, login, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
page.setDefaultTimeout(12000)
await login(page)
const get = async (path) => (await page.request.get(base + '/api/' + path)).json()
const put = async (path, data) => assert.ok((await page.request.put(base + '/api/' + path, { data })).ok(), path)
const album = (await get('albums')).albums.find((a) => a.songCount === 3)
const tracks = (await get('albums/' + album.id)).discs.flatMap((d) => d.tracks)
const lyrics = (i) => get('songs/' + tracks[i].id + '/lyrics')
const open = async (i) => {
  await page.goto(base + '/lyrics/' + tracks[i].id)
  await page.click('.le-bar [role=tab]:has-text("对轨")')
  await page.waitForSelector('.tm-rows')
}
const start_ = (n) => page.locator(`[aria-label="开始时间 ${n}"]`)
const end = (n) => page.locator(`[aria-label="结束时间 ${n}"]`)
const text = (n) => page.locator(`.tm-text[aria-label="歌词 ${n}"]`)
const save = page.locator('.tm-tools .btn.primary:has-text("保存")')
const seconds = async (field) => {
  const v = await field.inputValue()
  if (!v) return undefined
  const [m, s] = v.split(':')
  return Number(m) * 60 + Number(s)
}
const near = (a, b, by = 0.15) => assert.ok(Math.abs(a - b) <= by, `${a} is not near ${b}`)
const heard = () => page.evaluate(() => window.__engine.mediaTime)
const settle = () => page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))))
const pause = () => page.evaluate(() => window.__engine.pause())
const playing = () => page.waitForFunction(() => !window.__engine.audio.paused && window.__engine.audio.currentTime > 0)
/** a key while the song plays at a time */
const at = async (t, key) => {
  await page.evaluate((t) => window.__engine.seek(t), t)
  await page.waitForFunction(() => !window.__engine.audio.seeking)
  await settle()
  await page.keyboard.press(key)
}

await step('tap', async () => {
  await put('songs/' + tracks[0].id + '/lyrics', {
    content: 'first line\n夜の街\nthird line here\nlast', format: 'text',
    translations: [{ lang: 'zh-CN', content: '[00:50.000]第一行\n[01:40.000]夜晚\n[02:30.000]第三行\n[03:20.000]最后' }], offsetMs: 0,
  })
  await open(0)
  await expect(page.locator('.tm-tools')).toContainText(['', '4 行还没有时间'])
  await expect(page.locator('.tm-wave')).toHaveCount(0) // the waveform is there
  await expect(save).toBeDisabled()
  await page.keyboard.press('j') // nothing plays yet
  await expect(start_(1)).toHaveValue('')
  await page.keyboard.press('Space')
  await playing()
  await at(1, 'j')
  await at(1.8, 'k')
  await page.click('.tm-tools .seg button:has-text("逐字")')
  await expect(page.locator('.tm-words button.on')).toHaveText('夜')
  await at(3, 'j')
  await at(3.4, 'j')
  await at(3.8, 'j')
  await at(4.2, 'k')
  await page.click('.tm-tools .seg button:has-text("逐行")')
  await at(5, 'j')
  await pause()
  near(await seconds(start_(1)), 1)
  near(await seconds(end(1)), 1.8)
  near(await seconds(start_(2)), 3)
  near(await seconds(end(2)), 4.2)
  near(await seconds(start_(3)), 5)
  await expect(page.locator('.tm-row.on .tm-text')).toHaveValue('last')
  await page.locator('.tm-rows').click({ position: { x: 5, y: 60 } })
  await shot('tapped')

  // undo and redo go tap by tap
  await page.keyboard.press('Control+z')
  await expect(start_(3)).toHaveValue('')
  await page.keyboard.press('Control+Shift+z')
  near(await seconds(start_(3)), 5)

  // the last line has no time: asked, then placed between its neighbours
  await page.keyboard.press('Control+s')
  await expect(page.locator('.confirm-modal')).toContainText('1 行没有时间')
  await confirmYes(page)
  await expect(save).toBeDisabled()
  const saved = await lyrics(0)
  assert.equal(saved.format, 'elrc')
  const rows = saved.content.split('\n')
  assert.match(rows[0], /^\[00:0[01]\.\d{3}\]first line$/)
  assert.match(rows[1], /^\[00:01\.\d{3}\]$/)
  assert.match(rows[2], /^\[00:0[23]\.\d{3}\]<[\d:.]+>夜<[\d:.]+>の<[\d:.]+>街<[\d:.]+>$/)
  assert.deepEqual(saved.translations[0].content.split('\n').map((l) => l.slice(11)), ['第一行', '夜晚', '第三行', '最后'])
  assert.equal(await page.evaluate(() => window.__engine.audio.paused), true)
})

await step('by-hand', async () => {
  await put('songs/' + tracks[1].id + '/lyrics', {
    content: '[00:02.00]one two\n[00:04.00]three\n[00:06.00]four', translations: [{ lang: 'zh-CN', content: '[00:02.00]一二\n[00:04.00]三\n[00:06.00]四' }], offsetMs: 500,
  })
  await open(1)
  // the offset is in the times
  await expect(start_(1)).toHaveValue('0:01.500')
  await start_(2).fill('3.25')
  await start_(2).press('Enter')
  await expect(start_(2)).toHaveValue('0:03.250')
  await start_(2).fill('nonsense')
  await start_(2).press('Enter')
  await expect(start_(2)).toHaveValue('0:03.250')
  await page.keyboard.press('.')
  await page.keyboard.press('Shift+Period')
  await expect(start_(2)).toHaveValue('0:03.360')
  await choose(page.locator('.tm-tools .ui-select[aria-label="平移时间"]'), 'all')
  await page.keyboard.press('Shift+Comma')
  await expect(start_(1)).toHaveValue('0:01.400')
  await expect(start_(3)).toHaveValue('0:05.400')

  // drag the last line half a second (80 px are one) to the right
  const box = await page.locator('.tm-line').boundingBox()
  const x = box.x + 5.4 * 80 + 60
  const y = box.y + 18 + 84 + 12
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 20, y)
  await page.mouse.move(x + 40, y)
  await page.mouse.up()
  near(await seconds(start_(3)), 5.9, 0.03)
  await page.keyboard.press('Control+z')
  await expect(start_(3)).toHaveValue('0:05.400') // one drag, one step

  // split at the caret and join again
  await text(1).click()
  await text(1).evaluate((el) => el.setSelectionRange(3, 3))
  await page.keyboard.press('Enter')
  await expect(text(1)).toHaveValue('one')
  await expect(text(2)).toHaveValue('two')
  await expect(text(2)).toBeFocused()
  await page.keyboard.press('Backspace')
  await expect(text(1)).toHaveValue('one two')
  await expect(text(1)).toBeFocused()
  await page.keyboard.type('X')
  await expect(text(1)).toHaveValue('one Xtwo')
  await page.keyboard.press('Escape')
  await page.click('.tm-tools button:has-text("估算逐字时间")')
  await shot('by-hand')

  // leaving asks first
  await page.click('.le-bar [role=tab]:has-text("文本")')
  await expect(page.locator('.confirm-modal')).toContainText('还没有保存')
  await page.keyboard.press('Escape')
  await page.locator('.confirm-modal').waitFor({ state: 'detached' })
  await save.click()
  await expect(save).toBeDisabled()
  const saved = await lyrics(1)
  assert.equal(saved.offsetMs, 0)
  assert.match(saved.content, /^\[00:01\.400\]<00:01\.400>one <.*>Xtwo<.*>\n\[00:03\.260\]three\n\[00:05\.400\]four/)
  assert.equal(saved.translations[0].content, '[00:01.400]一二\n[00:03.260]三\n[00:05.400]四')
})

await step('playback', async () => {
  await open(1)
  await choose(page.locator('.tm-tools .ui-select[aria-label="播放速度"]'), '0.5')
  await page.locator('.tm-row').nth(1).locator('.icon-btn').first().click()
  await playing()
  await expect.poll(() => page.evaluate(() => window.__engine.audio.playbackRate)).toBe(0.5)
  await expect.poll(heard).toBeGreaterThan(3.2)
  await expect(page.locator('.tm-row.singing .tm-text')).toHaveValue('three')
  await shot('playing')
  // the end of the song does not go on to the next
  await page.evaluate(() => window.__engine.seek(window.__engine.audio.duration - 0.6))
  await page.waitForFunction(() => window.__engine.audio.paused)
  await expect(page.locator('.tm-rows')).toBeVisible()
  assert.ok((await page.evaluate(() => window.__engine.audio.src)).includes(encodeURIComponent(tracks[1].id)))
  // normal speed elsewhere
  await page.click('.le-bar [role=tab]:has-text("文本")')
  await expect.poll(() => page.evaluate(() => window.__engine.audio.playbackRate)).toBe(1)
})

await step('phone', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(0)
  await page.locator('.tm-tools button[aria-label="播放"]').click()
  await playing()
  const before = await start_(1).inputValue()
  await page.evaluate(() => window.__engine.seek(1.5))
  await settle()
  await page.locator('.tm-tap').first().click()
  await expect(start_(1)).not.toHaveValue(before)
  await pause()
  await shot('phone')
  const wide = await page.evaluate(() => document.querySelector('#main-scroll').scrollWidth - document.querySelector('#main-scroll').clientWidth)
  assert.ok(wide <= 0, `scrolls sideways by ${wide}`)
})
await finish()
