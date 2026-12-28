// Songs of an album without a gap, the sleep timer and volume levelling.
import assert from 'node:assert/strict'
import { login, start } from './lib.mjs'

/** ms of silence between two songs that is not heard as a gap */
const GAP = 60

const { page, shot, step, finish, errors } = await start()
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

await step('scrobbling', async () => {
  const accounts = { listenbrainz: {}, lastfm: {} }
  let allowed = false
  await page.route(/\/api\/(scrobbling|settings\/lastfm)/, async (route) => {
    const r = route.request()
    const call = `${r.method()} ${new URL(r.url()).pathname.replace('/api/', '')}`
    const refuse = (code) => route.fulfill({ status: 400, json: { error: 'no', code } })
    if (call === 'PUT scrobbling/listenbrainz') {
      if (r.postDataJSON().token !== 'right') return refuse('listenBrainzToken')
      accounts.listenbrainz = { name: 'listener', waiting: 2 }
    } else if (call === 'DELETE scrobbling/listenbrainz') accounts.listenbrainz = {}
    else if (call === 'PUT settings/lastfm') {
      if (r.postDataJSON().secret !== 'right') return refuse('lastfmKey')
      accounts.lastfm.ready = true
    } else if (call === 'POST scrobbling/lastfm/token') return route.fulfill({ json: { token: 'tok', url: new URL('/api/health', page.url()).href } })
    else if (call === 'PUT scrobbling/lastfm') {
      if (!allowed) return refuse('lastfmNotAllowed')
      accounts.lastfm = { ready: true, name: 'fan' }
    } else if (call === 'DELETE scrobbling/lastfm') accounts.lastfm = { ready: true }
    return route.fulfill({ json: accounts })
  })
  await page.goto(new URL('/settings/scrobbling', page.url()).href)
  const [lb, fm] = [page.locator('.set-group').nth(0), page.locator('.set-group').nth(1)]
  const confirm = () => page.locator('.confirm-modal .confirm-actions .btn').last().click()
  await lb.getByLabel('用户令牌').fill('right')
  await shot('scrobbling')
  await lb.getByRole('button', { name: '关联', exact: true }).click()
  await lb.getByText('已关联 listener').waitFor()
  await lb.getByText('还有 2 条待发送').waitFor()

  await fm.getByLabel('API key').fill('key')
  await fm.getByLabel('Shared secret').fill('wrong')
  await fm.getByRole('button', { name: '保存' }).click()
  await fm.getByText('Last.fm 不接受这个 API key').waitFor()
  await fm.getByLabel('Shared secret').fill('right')
  await fm.getByRole('button', { name: '保存' }).click()
  await fm.getByRole('button', { name: '更换' }).waitFor()
  await fm.getByRole('button', { name: '关联', exact: true }).click()
  const popup = page.waitForEvent('popup')
  await fm.getByRole('link', { name: '前往 Last.fm' }).click()
  await (await popup).close()
  await fm.getByRole('button', { name: '我已允许' }).click()
  await fm.getByText('还没有在 Last.fm 网页上允许访问').waitFor()
  await shot('scrobbling-allow')
  allowed = true
  await page.evaluate(() => window.dispatchEvent(new Event('focus'))) // back from Last.fm
  await fm.getByText('已关联 fan').waitFor()
  await shot('scrobbling-linked')
  await fm.getByRole('button', { name: '取消关联' }).click()
  await confirm()
  await fm.getByRole('button', { name: '关联', exact: true }).waitFor()
  await lb.getByText('已关联 listener').waitFor()
  await lb.getByRole('button', { name: '取消关联' }).click()
  await confirm()
  await lb.getByLabel('用户令牌').waitFor()
  // the browser reports the requests refused above
  errors.splice(0, errors.length, ...errors.filter((e) => !e.includes('status of 400')))
})
await finish()
