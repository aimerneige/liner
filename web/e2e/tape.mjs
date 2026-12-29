// Exercise the cassette deck against a real album and the same media clock as the lyrics.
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
await page.click('.sp-chip[data-style="tape"]')
await page.waitForSelector('.tp-keys')
await page.waitForSelector('.stage-layer:not([data-out])')
page.setDefaultTimeout(6000)
const key = (name) => page.locator('.tp-deck').getByRole('button', { name, exact: true })
const press = (name) => key(name).click()
const time = () => page.evaluate(() => window.__engine.audio.currentTime)
const paused = (expected) => page.waitForFunction((value) => window.__engine.audio.paused === value, expected)
const packs = () => page.locator('.tp-pack').evaluateAll((els) => els.map((el) => Number(el.getAttribute('r'))))
const hub = () => page.locator('.tp-hub').first().evaluate((el) => el.style.transform)

await step('playback', async () => {
  const [left, right] = await packs()
  assert.ok(left > 24 && right < 13, `reels at the start: ${left} / ${right}`)
  await page.evaluate(() => window.__engine.seek(54))
  await page.waitForSelector('.tp-line[aria-current=true] .tp-tr')
  await page.waitForSelector('.tp-line[aria-current=true] .tp-roman')
  await page.waitForTimeout(1500)
  await shot('playing')
  // the highlighter is on the line being sung, and stays on those above
  const stroke = (line) => page.locator(`.tp-line${line} .w`).first().evaluate((el) => getComputedStyle(el, '::before').content)
  assert.notEqual(await stroke('[aria-current=true]'), 'none')
  assert.notEqual(await stroke('[data-sung]'), 'none')
  assert.equal(await stroke(':not([data-sung], [aria-current=true])'), 'none')
  assert.ok((await packs())[1] > right, 'the tape did not move to the right reel')
  const before = await hub()
  await page.waitForTimeout(200)
  assert.notEqual(await hub(), before)
  assert.equal(await key('播放').getAttribute('aria-pressed'), 'true')
  const displayed = await page.locator('.tp-seek').evaluate((el) => el.valueAsNumber)
  assert.ok(Math.abs(displayed - (await time())) < 2, `stale progress ${displayed}`)
  const seconds = Number(await page.locator('.tp-counter').getAttribute('data-seconds'))
  assert.ok(Math.abs(seconds - (await time())) < 2, `stale counter ${seconds}`)
  await press('暂停')
  await paused(true)
  await page.waitForSelector('.tp-keys [aria-label="暂停"][aria-pressed=true]')
  await press('停止并回到开头')
  assert.equal(await time(), 0)
  await page.waitForSelector('.tp-keys [aria-label="暂停"][aria-pressed=false]')
  await page.locator('.tp-seek').click()
  assert.ok(Math.abs((await time()) - 261 / 2) < 2)
  // Scrolling a line into view must not pull the whole deck off its shelf.
  const shelf = page.locator('.tp-shelf')
  const beforeSeek = await shelf.boundingBox()
  await page.locator('.tp-line[data-line="33"]').click()
  await paused(false)
  assert.ok(Math.abs((await time()) - 132) < 1)
  assert.deepEqual(await shelf.boundingBox(), beforeSeek)
})

await step('winding', async () => {
  await press('暂停')
  await paused(true)
  await page.evaluate(() => window.__engine.seek(100))
  await press('前进 5 秒，按住快进')
  assert.ok(Math.abs((await time()) - 105) < 0.5)
  await press('后退 5 秒，按住快退')
  assert.ok(Math.abs((await time()) - 100) < 0.5)
  const box = await key('后退 5 秒，按住快退').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.waitForTimeout(1500)
  await page.mouse.up()
  const at = await time()
  assert.ok(at < 92, `held rewind only reached ${at}`)
  await page.waitForTimeout(300)
  assert.equal(await time(), at)
  await key('前进 5 秒，按住快进').focus()
  await page.keyboard.press('Enter')
  assert.ok(Math.abs((await time()) - at - 5) < 0.5)
})

await step('door', async () => {
  await press('播放')
  await paused(false)
  await press('打开带仓')
  await paused(true)
  await page.waitForTimeout(700)
  await shot('open')
  const door = await page.locator('.tp-door').boundingBox()
  const well = await page.locator('.tp-well').boundingBox()
  const screen = await page.locator('.tp-screen').boundingBox()
  assert.ok(door.y > well.y + well.height * 0.1, 'the open door should reveal the transport')
  assert.ok(door.x + door.width < screen.x, 'the tilted door covers the meters')
  assert.equal(await page.locator('.tp-spindle').first().isVisible(), false)
  await press('播放')
  await paused(false)
  await page.waitForSelector('.tp-well[data-open=false]')
  await page.waitForSelector('.tp-spindle')
})

// Tones of our own go in where the song does, and are measured at the meters.
await step('tape sound', async () => {
  await press('暂停')
  await paused(true)
  const level = () => page.evaluate(async () => {
    const e = window.__engine
    const probe = e.ctx.createAnalyser()
    probe.fftSize = 8192
    probe.smoothingTimeConstant = 0
    e.analyser.connect(probe)
    const db = []
    for (const hz of [1000, 12000]) {
      const tone = e.ctx.createOscillator()
      const gain = e.ctx.createGain()
      tone.frequency.value = hz
      gain.gain.value = 0.2
      tone.connect(gain).connect(e.bus)
      tone.start()
      await new Promise((r) => setTimeout(r, 700))
      const bins = new Float32Array(probe.frequencyBinCount)
      probe.getFloatFrequencyData(bins)
      const at = Math.round((hz / e.ctx.sampleRate) * probe.fftSize)
      db.push(Math.max(...bins.slice(at - 6, at + 7)))
      tone.stop()
      gain.disconnect()
    }
    await new Promise((r) => setTimeout(r, 400))
    const wave = new Float32Array(probe.fftSize)
    probe.getFloatTimeDomainData(wave)
    e.analyser.disconnect(probe)
    return { mid: db[0], high: db[1], rest: Math.max(...wave.map(Math.abs)) }
  })
  const button = key('磁带音色')
  assert.equal(await button.getAttribute('aria-pressed'), 'true')
  const tape = await level()
  await button.click()
  assert.equal(await button.getAttribute('aria-pressed'), 'false')
  await page.waitForTimeout(600)
  const original = await level()
  console.log('levels', JSON.stringify({ tape, original }))
  assert.ok(original.high - tape.high > 20, 'the highs are still there')
  assert.ok(Math.abs(original.mid - tape.mid) < 3, 'the loudness changed')
  assert.ok(Math.abs(original.mid - original.high) < 1, 'the original is altered')
  assert.ok(tape.rest < 1e-3 && original.rest < 1e-5, 'sound while paused')
  await button.click()
  // only this style has it, and Now Playing has to be open
  const on = () => page.evaluate(() => window.__engine.tapeOn)
  assert.equal(await on(), true)
  await page.keyboard.press('1')
  await page.waitForFunction(() => !window.__engine.tapeOn)
  await page.click('.style-btn')
  await page.click('.sp-chip[data-style="tape"]')
  await page.waitForSelector('.tp-keys')
  await page.waitForSelector('.stage-layer:not([data-out])')
  assert.equal(await on(), true)
  await page.click('.dock-collapse')
  await page.waitForFunction(() => !window.__engine.tapeOn)
  await page.click('.pb-art')
  await page.waitForSelector('.tp-keys')
  await page.waitForFunction(() => window.__engine.tapeOn)
  await press('播放')
  await paused(false)
})

await step('amplifier', async () => {
  const dial = await page.locator('.tp-middle .hf-dial').boundingBox()
  await page.mouse.click(dial.x + dial.width / 2, dial.y + 4)
  const volume = () => page.evaluate(() => window.__engine.volume)
  assert.ok(Math.abs((await volume()) - 0.5) < 0.02)
  await press('静音')
  assert.equal(await volume(), 0)
  await press('静音')
  assert.ok(Math.abs((await volume()) - 0.5) < 0.02)
})

await step('reduced-motion', async () => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForSelector('.stage[data-still=true]')
  const previous = await hub()
  await page.waitForTimeout(280)
  assert.equal(await hub(), previous)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
})

await page.evaluate(() => { window.__engine.pause(); window.__engine.seek(89) })
for (const [width, height] of [[1280, 720], [1920, 1080], [390, 844], [320, 568], [844, 390], [768, 1024]]) {
  await step(`${width}x${height}`, async () => {
    await page.setViewportSize({ width, height })
    await page.mouse.move(10, 20)
    await page.waitForTimeout(850)
    await shot(`tape-${width}x${height}`)
    const [shelf, card, dock, scroll, line] = await Promise.all(
      ['.tp-shelf', '.tp-inlay', '.dock', '.tp-scroll', '.tp-line[aria-current=true]'].map((s) => page.locator(s).boundingBox()),
    )
    for (const box of [shelf, card]) {
      assert.ok(box.y >= 0 && box.x >= 0 && box.x + box.width <= width && box.y + box.height <= dock.y, JSON.stringify({ box, dock }))
    }
    assert.ok(line.y >= scroll.y - 1 && line.y + line.height <= scroll.y + scroll.height + 1)
  })
}

await step('side B', async () => {
  await page.setViewportSize({ width: 1440, height: 900 })
  // the last song is on the second side, where the tape runs back
  const songs = await page.evaluate(() => JSON.parse(localStorage.getItem('liner-player') ?? '{}').queue?.length ?? 0)
  for (let i = 0; i < 40 && (await page.locator('.tp-direction').getAttribute('data-side')) === 'A'; i++) {
    await press('下一首')
    await page.waitForTimeout(700)
  }
  assert.equal(await page.locator('.tp-direction').getAttribute('data-side'), 'B', `queue ${songs}`)
  await page.waitForSelector('.tp-track:has-text("SIDE B")')
  await page.waitForTimeout(2500)
  const [, before] = await packs()
  await page.evaluate(() => window.__engine.seek(120))
  await page.waitForTimeout(2000)
  await shot('side-b')
  assert.ok((await packs())[1] < before, 'side B should wind the tape back')
})

await step('without lyrics', async () => {
  await page.route(/\/api\/songs\/[^/]+\/lyrics$/, (route) => route.fulfill({ json: { found: false } }))
  await press('上一首')
  await press('上一首')
  await page.waitForSelector('.tp-scroll .nl-hint')
  await page.waitForTimeout(900)
  await shot('without-lyrics')
})

await finish()
