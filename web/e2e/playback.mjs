// Songs of an album without a gap, the sleep timer and volume levelling.
import assert from 'node:assert/strict'
import { login, start } from './lib.mjs'

/** ms of silence between two songs that is not heard as a gap */
const GAP = 60

const { page, shot, step, finish } = await start()
await page.route(/\/api\/albums\/[^/?]+$/, async (route) => {
  const response = await route.fetch()
  const album = await response.json()
  for (const s of album.discs?.flatMap((d) => d.tracks) ?? []) s.replayGain = { albumGain: -6, trackGain: -12 }
  await route.fulfill({ response, json: album })
})
const src = () => page.evaluate(() => window.__engine.audio.getAttribute('src'))
const until = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 15000 })
/** plays the album of two short songs from its first */
const playAlbum = async () => {
  await page.locator('.acard', { hasText: 'Joint Single' }).locator('.acard-play').click()
  await until(() => !window.__engine.audio.paused && window.__engine.audio.currentTime > 0.3)
}
const nearEnd = (left) => page.evaluate((left) => window.__engine.seek(window.__engine.audio.duration - left), left)

await login(page)

await step('gapless', async () => {
  await playAlbum()
  await page.evaluate(() => {
    // what is about to be heard, by the length of its silences
    const { ctx, analyser } = window.__engine
    const node = ctx.createScriptProcessor(1024, 1, 1)
    window.__silence = { now: 0, longest: 0 }
    node.onaudioprocess = (e) => {
      const s = window.__silence
      for (const v of e.inputBuffer.getChannelData(0)) {
        s.now = Math.abs(v) < 1e-4 ? s.now + 1 : 0
        s.longest = Math.max(s.longest, s.now)
      }
    }
    analyser.connect(node).connect(ctx.destination)
  })
  await page.getByRole('button', { name: '循环模式' }).click() // the two songs over and over
  // the first change is a guess, later ones have been measured
  for (let i = 0; i < 4; i++) {
    const before = await src()
    await nearEnd(4)
    await page.waitForTimeout(1500)
    await page.evaluate(() => Object.assign(window.__silence, { now: 0, longest: 0 }))
    await until((before) => window.__engine.audio.getAttribute('src') !== before && window.__engine.audio.currentTime > 0.6, before)
    const ms = await page.evaluate(() => (window.__silence.longest / window.__engine.ctx.sampleRate) * 1000)
    const lead = await page.evaluate(() => window.__engine.audio.lead)
    console.log(`gap ${ms.toFixed(1)} ms, lead ${lead.toFixed(1)} ms`)
    assert.ok(ms < GAP, `a gap of ${ms} ms`)
    assert.equal(await page.evaluate(() => window.__engine.audio.paused), false)
  }
})

await step('levelling', async () => {
  await page.goto(new URL('/settings/playback', page.url()).href)
  await page.locator('.seg button', { hasText: '按专辑' }).click()
  await shot('settings-playback')
  await page.goto(new URL('/', page.url()).href)
  await page.waitForSelector('.acard')
  await playAlbum()
  assert.ok(Math.abs((await page.evaluate(() => window.__engine.audio.side.node.gain.value)) - 0.501) < 0.01)
  await page.locator('.chain-badge').click()
  assert.match(await page.locator('.chain-panel').innerText(), /音量均衡 -6\.0 dB/)
  await page.keyboard.press('Escape')
})

await step('sleep', async () => {
  await page.getByRole('button', { name: '睡眠定时' }).click()
  await page.getByRole('button', { name: '30 分钟后' }).click()
  await page.locator('.sleep-panel').waitFor({ state: 'detached' })
  assert.match(await page.locator('.sleep-btn').innerText(), /^(30:00|29:5\d)$/)
  await page.locator('.sleep-btn').click()
  await page.waitForTimeout(400)
  await shot('sleep')
  await page.getByRole('button', { name: '播完这首' }).click()
  const before = await src()
  await nearEnd(2)
  await until(() => window.__engine.audio.paused)
  await page.waitForTimeout(500)
  assert.equal(await src(), before)
  assert.equal(await page.locator('.sleep-btn').innerText(), '')
})

await step('listenbrainz', async () => {
  let account = {}
  await page.route('**/api/scrobbling**', async (route) => {
    const r = route.request()
    if (r.method() === 'PUT') {
      if (r.postDataJSON().token !== 'right') return route.fulfill({ status: 400, json: { error: 'no', code: 'listenBrainzToken' } })
      account = { name: 'listener', waiting: 2 }
    } else if (r.method() === 'DELETE') account = {}
    return route.fulfill({ json: { listenbrainz: account } })
  })
  await page.goto(new URL('/settings/scrobbling', page.url()).href)
  await page.getByLabel('用户令牌').fill('right')
  await shot('listenbrainz')
  await page.getByRole('button', { name: '关联', exact: true }).click()
  await page.getByText('已关联 listener').waitFor()
  await page.getByText('还有 2 条待发送').waitFor()
  await shot('listenbrainz-linked')
  await page.getByRole('button', { name: '取消关联' }).click()
  await page.locator('.confirm-modal .confirm-actions .btn').last().click()
  await page.getByLabel('用户令牌').waitFor()
})
await finish()
