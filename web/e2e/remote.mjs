// The public API's playback part, against two real pages: both play at once,
// each is seen and controlled by its id, and a page nobody has clicked in says
// that it may not play.
//   LINER_PASS=... node e2e/remote.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { base, login, start } from './lib.mjs'

const { page, open, step, finish } = await start()
await login(page)
const token = await page.evaluate(async () => {
  const body = JSON.stringify({ name: 'e2e', scopes: ['library', 'control'] })
  return (await (await fetch('/api/auth/me/tokens', { method: 'POST', body })).json()).token
})
const v1 = async (path, body, method = body === undefined ? 'GET' : 'POST') => {
  const r = await fetch(`${base}/api/v1${path}`, { method, body: body && JSON.stringify(body), headers: { Authorization: `Bearer ${token}` } })
  return { status: r.status, type: r.headers.get('content-type'), ...(r.headers.get('content-type')?.includes('json') ? await r.json() : {}) }
}
const paused = (p) => p.evaluate(() => window.__engine.audio.paused)
const { albums } = await v1('/albums?size=3')
const second = await open()

await step('play', async () => {
  const r = await v1('/player/play', { albumId: albums[0].id })
  assert.equal(r.status, 200, JSON.stringify(r))
  assert.equal(r.playing, true)
  assert.equal(r.song.albumId, albums[0].id)
  assert.equal(await paused(page), false)
  const cover = await v1(r.song.coverUrl.replace('/api/v1', '') + '?format=jpeg&size=240')
  assert.equal(cover.type, 'image/jpeg')
})

await step('two-devices', async () => {
  const first = (await v1('/devices')).devices[0].id
  await login(second)
  await second.waitForTimeout(500)
  const { devices } = await v1('/devices')
  assert.equal(devices.length, 2)
  const other = devices.find((d) => d.id !== first).id
  assert.equal((await v1(`/player/play?device=${other}`, { albumId: albums[1].id })).status, 200)
  assert.deepEqual([await paused(page), await paused(second)], [false, false])
  assert.equal((await v1('/now-playing')).id, other)
  assert.equal((await v1(`/player/pause?device=${first}`, {})).playing, false)
  assert.deepEqual([await paused(page), await paused(second)], [true, false])
  assert.equal((await v1(`/player/volume?device=${first}`, { volume: 0.3 })).volume, 0.3)
  // a reload keeps the id
  await second.reload()
  await second.waitForSelector('.acard')
  await second.waitForTimeout(1000)
  assert.deepEqual((await v1('/devices')).devices.map((d) => d.id).sort(), [first, other].sort())
  await second.close()
  await page.waitForTimeout(500)
  assert.equal((await v1('/devices')).devices.length, 1)
})

await step('blocked', async () => {
  const known = (await v1('/devices')).devices.map((d) => d.id)
  const strict = await chromium.launch({ args: ['--autoplay-policy=user-gesture-required'] })
  const context = await strict.newContext({ storageState: await page.context().storageState() })
  const p = await context.newPage()
  await p.goto(base)
  // Playwright runs its scripts as if somebody had clicked, waitForSelector
  // too: the page must be left alone until the command has come
  let id
  for (let i = 0; i < 50 && !id; i++) {
    await new Promise((r) => setTimeout(r, 200))
    id = (await v1('/devices')).devices.find((d) => !known.includes(d.id))?.id
  }
  assert.ok(id)
  const r = await v1(`/player/play?device=${id}`, { albumId: albums[0].id })
  assert.deepEqual([r.status, r.code], [409, 'autoplayBlocked'])
  await strict.close()
})

await finish()
