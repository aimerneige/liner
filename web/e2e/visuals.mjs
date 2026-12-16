// Instrumental playback, user overrides and WebGL fallback in the real player.
import assert from 'node:assert/strict'
import { login, start } from './lib.mjs'

const { page, shot, finish } = await start({ viewport: { width: 1280, height: 800 } })
await page.route(/\/api\/songs\/[^/]+\/lyrics$/, route =>
  route.fulfill({ json: { found: false, kind: 'instrumental', instrumental: true } }),
)
await login(page)
await page.locator('.acard-art').first().click()
await page.click('.album-actions .btn.primary')
await page.click('.pb-art')
await page.waitForSelector('.iv-silk canvas:first-child')
await page.waitForFunction(() => !window.__engine.audio.paused)
// A real test-library tone must reach the shader, even without percussion.
await page.waitForFunction(() => {
  const gl = document.querySelector('.idle-visual canvas').getContext('webgl2')
  const program = gl.getParameter(gl.CURRENT_PROGRAM)
  const read = key => gl.getUniform(program, gl.getUniformLocation(program, key))
  return read('time') > 0 && Array.from({ length: 16 }, (_, i) => read(`bands[${i}]`)).some(v => v > .05)
})
await page.evaluate(() => window.__engine.pause())
await page.waitForSelector('.nl-visuals')
await page.waitForTimeout(650)
const select = async name => {
  await page.getByRole('radio', { name, exact: true }).check()
  await page.waitForTimeout(200)
}
const visual = page.locator('.idle-visual')
assert.equal(await page.locator('.nl-hint').innerText(), '纯音乐')
await shot('silk')
for (const [name, shape] of [['星仪', 'orbit'], ['花序', 'flower'], ['光海', 'sea']]) {
  await select(name)
  await page.waitForSelector('.iv-' + shape + ' canvas:first-child')
  await shot(shape)
}
await select('关闭')
assert.equal(await visual.count(), 0)
await select('随主题')
await page.setViewportSize({ width: 320, height: 568 })
await page.emulateMedia({ reducedMotion: 'reduce' })
await page.waitForSelector('.stage[data-still=true]')
const picker = await page.locator('.nl-visuals').boundingBox()
const dock = await page.locator('.dock').boundingBox()
assert.ok(picker.x >= 0 && picker.x + picker.width <= 320 && picker.y + picker.height <= dock.y)
await shot('mobile')
await visual.locator('canvas:first-child').evaluate(el => {
  const gl = el.getContext('webgl2')
  if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL error')
  el.loss = gl.getExtension('WEBGL_lose_context')
  el.loss.loseContext()
})
await page.waitForSelector('.iv-silk canvas:last-child')
await shot('fallback')
await visual.locator('canvas:first-child').evaluate(el =>
  el.loss.restoreContext(),
)
await page.waitForSelector('.iv-silk canvas:first-child')
await finish()
