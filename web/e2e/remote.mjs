// The public API's playback part, against two real pages: both play at once,
// each is seen and controlled by its id, and a page nobody has clicked in says
// that it may not play.
//   LINER_PASS=... node e2e/remote.mjs out/   (see lib.mjs)
import assert from 'node:assert/strict'
import { chromium } from '@playwright/test'
import { base, login, start } from './lib.mjs'

const { page, open, shot, step, finish } = await start()
await login(page)
const token = await page.evaluate(async () => {
  const body = JSON.stringify({ name: 'e2e', scopes: ['library', 'history', 'control'] })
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

await step('panel', async () => {
  const other = await open()
  await login(other)
  const row = (p) => p.locator('.dev:not(.self)')
  await other.click('button[aria-label="播放设备"]')
  await other.waitForSelector('.dev.self')
  await row(other).waitFor()
  // renamed from there, and remembered
  await row(other).locator('button[aria-label^="重命名"]').click()
  await other.getByLabel('设备名称').fill('客厅')
  await other.keyboard.press('Enter')
  await other.waitForSelector('.dev:not(.self) .q-title:has-text("客厅")')
  assert.equal(await page.evaluate(() => localStorage.getItem('liner.deviceName')), '客厅')
  // controlled from there
  await row(other).locator('button[aria-label="播放"]').click()
  await page.waitForFunction(() => !window.__engine.audio.paused)
  await row(other).locator('button[aria-label="暂停"]').waitFor()
  await shot('devices', other)
  // moved there, to the same place in the song, and back
  await v1('/player/seek', { position: 60 })
  const song = (await v1('/now-playing')).song.id
  await row(other).locator('button:has-text("转到本机播放")').click()
  await other.waitForFunction(() => !window.__engine.audio.paused && window.__engine.audio.currentTime > 55)
  await page.waitForFunction(() => window.__engine.audio.paused)
  const now = await v1('/now-playing')
  assert.equal(now.song.id, song)
  await row(other).locator('button:has-text("转到这里播放")').click()
  await page.waitForFunction(() => !window.__engine.audio.paused)
  await other.waitForFunction(() => window.__engine.audio.paused)
  await other.close()
  // on a phone, from the library's head
  const phone = await open({ width: 390, height: 844 })
  await login(phone)
  await phone.click('.mobile-heading button[aria-label="播放设备"]')
  await phone.waitForSelector('dialog .dev:not(.self)')
  await phone.waitForTimeout(500)
  await shot('devices-phone', phone)
  await phone.close()
  await page.evaluate(() => window.__engine.pause())
})

await step('mcp', async () => {
  const mcp = async (method, params = {}) => {
    const r = await fetch(`${base}/api/mcp`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-06-18' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    })
    assert.equal(r.status, 200)
    return (await r.json()).result
  }
  const call = async (name, args = {}) => {
    const r = await mcp('tools/call', { name, arguments: args })
    assert.ok(!r.isError, JSON.stringify(r))
    return JSON.parse(r.content[0].text)
  }
  assert.equal((await mcp('tools/list')).tools.length, 11)
  const found = await call('search_library', { query: 'Lemon' })
  assert.equal(found.songs[0].title, 'Lemon')
  const album = await call('get_album', { id: found.songs[0].albumId })
  assert.equal(album.discs[0].songs.length, 3)
  const artist = await call('get_artist', { id: album.artists[0].id })
  assert.ok(artist.albums.some((a) => a.id === album.id))
  await call('listening_stats', { days: 7, timezone: 'Asia/Shanghai' })
  assert.ok((await call('neglected_albums', { limit: 3 })).albums.length === 3)
  const playing = await call('play', { songId: found.songs[0].id })
  assert.equal(playing.song.title, 'Lemon')
  assert.equal(await paused(page), false)
  await call('control_playback', { action: 'pause' })
  assert.equal(await paused(page), true)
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
