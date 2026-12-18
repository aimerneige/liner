// Exercise the faceplate against the same audio element used by Now Playing.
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
await page.click('.sp-chip[data-style="cd"]')
await page.waitForSelector('.hf-transport')
await page.waitForSelector('.curtain', { state: 'hidden' })
page.setDefaultTimeout(8000)
const press = (name) => page.locator('.hf-rack').getByRole('button', { name, exact: true }).click()
const time = () => page.evaluate(() => window.__engine.audio.currentTime)
const paused = (value) => page.waitForFunction((expected) => window.__engine.audio.paused === expected, value)
const centerX = async (selector) => {
  const { x, width } = await page.locator(selector).boundingBox()
  return x + width / 2
}
// The album's own case stands upright and square to the viewer on the stand,
// not a drawn stand-in.
const checkCase = async () => {
  const face = page.locator('.hf-case [data-mesh="jewelCase"]')
  await face.waitFor()
  assert.equal(await page.locator('.hf-case > .cover').count(), 0)
  const top = await page.locator('.hf-top').boundingBox()
  const pad = await page.locator('.hf-top').evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom))
  const box = await face.boundingBox()
  // a jewel case is 142 × 125 mm; seen head-on, its outline keeps that ratio
  assert.ok(Math.abs(box.width / box.height - 142 / 125) < 0.03, `case seen at an angle: ${box.width} × ${box.height}`)
  assert.ok(Math.abs(box.y + box.height - (top.y + top.height - pad)) < 2, `case bottom ${box.y + box.height} vs stand ${top.y + top.height - pad} (${JSON.stringify(box)})`)
  assert.ok(Math.abs(box.x + box.width / 2 - (await centerX('.hf-rack'))) < 1)
  assert.equal(await page.locator('.hf-case').evaluate((el) => getComputedStyle(el).transform), 'none')
}

// Each brightness level must have exactly one square emitter pattern everywhere
// on the glass, including the text, counters, progress boundary and icons.
const checkMatrix = async (selector = '.hf-vfd canvas[data-pitch]') => {
  const display = page.locator(selector)
  await display.waitFor()
  const result = await display.evaluate((el) => {
    const pitch = Number(el.dataset.pitch)
    const ctx = el.getContext('2d')
    const { width, height } = el
    const rect = el.getBoundingClientRect()
    if (width % pitch || height % pitch || ctx.imageSmoothingEnabled) return 'fractional matrix'
    if (Math.round(rect.width * devicePixelRatio) !== width || Math.round(rect.height * devicePixelRatio) !== height) {
      return 'scaled backing store'
    }
    const pixels = new Uint32Array(ctx.getImageData(0, 0, width, height).data.buffer)
    const patterns = new Map()
    for (let y = 0; y < height; y += pitch) {
      for (let x = 0; x < width; x += pitch) {
        const base = y * width + x
        const reference = patterns.get(pixels[base])
        if (reference === undefined) {
          patterns.set(pixels[base], base)
          continue
        }
        for (let dy = 0; dy < pitch; dy++) {
          for (let dx = 0; dx < pitch; dx++) {
            const offset = dy * width + dx
            if (pixels[base + offset] !== pixels[reference + offset]) return 'inconsistent dot'
          }
        }
      }
    }
    return patterns.size >= 3 && patterns.size <= 6 ? 'ok' : `unexpected brightness levels: ${patterns.size}`
  })
  assert.equal(result, 'ok', selector)
}
// The spectrum analyzer and the deck counter are VFDs on the same emitter grid.
const checkRack = async () => {
  await checkMatrix()
  await checkMatrix('.hf-analyzer canvas[data-pitch]')
  // The 40 bands span the whole glass: no columns at the sides that never light.
  const fill = await page.locator('.hf-analyzer canvas[data-pitch]').evaluate((el) => {
    const cols = el.width / Number(el.dataset.pitch)
    return { bands: (cols + 1) % 40, fill: el.getBoundingClientRect().width / el.parentElement.getBoundingClientRect().width }
  })
  assert.equal(fill.bands, 0, 'analyzer columns are not whole bands')
  assert.ok(fill.fill > 0.99, `analyzer fills ${fill.fill} of its glass`)
  await checkMatrix('.hf-display canvas[data-pitch]')
}

await step('alignment', async () => {
  await checkCase()
  await page.locator('.hf-case').hover()
  await checkCase()
  assert.ok((await centerX('.hf-vfd')) > (await centerX('.hf-rack')))
})

// The case opens the 360° inspector over Now Playing, which keeps its keys
// away from the lyrics behind it, and closes back to the deck.
await step('inspect', async () => {
  await page.click('.hf-case')
  await page.waitForSelector('.ci.over-np [data-mesh="jewelCase"]')
  await shot('inspect')
  const translated = await page.locator('.hf-translation').count()
  await page.keyboard.press('t')
  assert.equal(await page.locator('.hf-translation').count(), translated)
  // Put the disc back: it flies from the deck into the case, and the song
  // stays loaded, stopped at the start, with the deck's tray empty.
  await page.keyboard.press('o')
  await page.locator('.ci .jc-tray-return').click()
  await page.waitForSelector('.cv-flying-disc')
  await page.waitForTimeout(250)
  await shot('return-flight')
  await page.waitForSelector('.cv-flying-disc', { state: 'detached' })
  await paused(true)
  assert.ok((await time()) < 0.5)
  await page.waitForSelector('.ci .jc-disc[role=button]')
  assert.equal(await page.locator('.hf-tray .cd').count(), 0)
  assert.equal(await page.locator('.np-empty').count(), 0)
  await page.waitForSelector('.hf-vfd h2:has-text("夜に駆ける")', { state: 'attached' })
  await shot('returned')
  // and back into the deck, playing again
  await page.locator('.ci .jc-disc[role=button]').first().click()
  await page.waitForSelector('.cv-flying-disc')
  await paused(false)
  await page.waitForSelector('.hf-tray .cd', { state: 'attached' })
  await page.keyboard.press('Escape')
  await page.waitForSelector('.ci', { state: 'detached' })
  await page.waitForSelector('.hf-transport')
})

await step('transport', async () => {
  assert.equal(await page.locator('.dock-center').count(), 0)
  await press('暂停')
  await paused(true)
  await press('停止并回到开头')
  assert.equal(await time(), 0)
  await press('前进 5 秒')
  await page.waitForSelector('.hf-lines [data-line="1"][aria-current=true]')
  assert.equal(await time(), 5)
  await press('后退 5 秒')
  assert.equal(await time(), 0)
  await page.locator('.hf-display input').click()
  const midway = await time()
  assert.ok(Math.abs(midway - 261 / 2) < 2)
  // The media element seeks immediately. Wait for the next lyric clock tick
  // before targeting the new line (the fixture has a line every four seconds).
  const line = Math.floor(midway / 4)
  await page.locator(`.hf-vfd [data-line="${line}"][aria-current=true]`).click()
  await paused(false)
  assert.ok(Math.abs((await time()) - line * 4) < 1)
  await checkRack()
  // A desktop deck shows the full TRACK legend in double-size glyphs.
  assert.equal(await page.locator('.hf-display canvas').getAttribute('data-zoom'), '2')
  await shot('stereo')
})

await step('amplifier', async () => {
  const dial = page.locator('.hf-dial')
  const box = await dial.boundingBox()
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + 3)
  await page.mouse.up()
  const volume = () => page.evaluate(() => window.__engine.volume)
  assert.ok(Math.abs((await volume()) - 0.5) < 0.02)
  await press('静音')
  assert.equal(await volume(), 0)
  await press('静音')
  assert.ok(Math.abs((await volume()) - 0.5) < 0.02)
  await press('波形显示')
  await page.waitForSelector('.hf-modes button:first-child[aria-pressed=true]')
  await page.waitForTimeout(300)
  await shot('wave')
  await press('峰值保持')
  await page.waitForSelector('.hf-modes button:last-child[aria-pressed=true]')
})

await step('tray', async () => {
  const closedDrawer = await page.locator('.hf-drawer').boundingBox()
  const rack = await page.locator('.hf-rack').boundingBox()
  const eject = await page.locator('.hf-eject').boundingBox()
  await press('打开碟仓')
  await paused(true)
  await page.waitForSelector('.hf-slot[data-open=true] .cd')
  await page.waitForTimeout(800)
  assert.equal(await page.locator('.hf-display canvas').getAttribute('data-zoom'), '2')
  const openDrawer = await page.locator('.hf-drawer').boundingBox()
  const cd = await page.locator('.hf-tray .cd').boundingBox()
  const slotCenter = await centerX('.hf-slot')
  const cdCenter = cd.x + cd.width / 2
  const drawerCenter = openDrawer.x + openDrawer.width / 2
  // Because the slot sits left of the rack's centre vanishing point, closer
  // 3D points project progressively further left while preserving aspect ratio.
  assert.ok(drawerCenter < cdCenter && cdCenter < slotCenter)
  assert.ok(openDrawer.x >= rack.x - 4)
  assert.ok(openDrawer.x + openDrawer.width < eject.x)
  assert.ok(Math.abs(openDrawer.width / openDrawer.height - closedDrawer.width / closedDrawer.height) < 0.06)
  await shot('tray')
  await press('播放')
  await paused(false)
  await page.waitForSelector('.hf-slot[data-open=false]')
})

await step('booklet', async () => {
  await page.keyboard.press('b')
  await page.waitForSelector('.bk.embedded')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.bk.embedded', { state: 'detached' })
  await page.keyboard.press('t')
  await page.waitForSelector('.hf-translation', { state: 'detached' })
  await page.keyboard.press('t')
  await page.waitForSelector('.hf-vfd [aria-current=true] .hf-translation')
})

// Settings switch the CD deck's counter between the dot matrix and segment
// tubes; the analyzer and the LD-80 lyric monitor stay matrices either way.
const setDisplay = async (index) => {
  await page.keyboard.press('s')
  await page.locator('.cd-display-mode button').nth(index).click()
  await page.keyboard.press('s')
  await page.waitForSelector('.drawer', { state: 'detached' })
}
const lit = (selector) =>
  page.locator(selector).evaluate((el) => {
    const data = el.getContext('2d').getImageData(0, 0, el.width, el.height).data
    let n = 0
    for (let i = 0; i < data.length; i += 4) if (data[i + 1] > 200 && data[i + 3] > 200) n++
    return n
  })
await step('segments', async () => {
  await setDisplay(1)
  await page.waitForSelector('.hf-display canvas[data-tube]')
  await page.waitForTimeout(400)
  assert.ok((await lit('.hf-display canvas')) > 200)
  await checkMatrix()
  await checkMatrix('.hf-analyzer canvas[data-pitch]')
  const range = await page.locator('.hf-display input').boundingBox()
  const display = await page.locator('.hf-display').boundingBox()
  assert.ok(range.y > display.y + display.height * 0.6 && range.y + range.height < display.y + display.height + 4)
  await shot('segments')
  await setDisplay(0)
  await page.waitForSelector('.hf-display canvas[data-pitch]')
  await checkRack()
})

// Each font redraws the monitor and the deck; Unifont needs no fallback for itself.
await step('fonts', async () => {
  const pick = async (name, fallback) => {
    await page.keyboard.press('s')
    await page.locator('.cd-font .seg button', { hasText: name }).click()
    const toggle = page.locator('.cd-font .toggle')
    assert.equal(await toggle.count(), name === 'Unifont' ? 0 : 1)
    if (fallback !== undefined && (await toggle.evaluate((el) => el.classList.contains('on'))) !== fallback) await toggle.click()
    await page.waitForTimeout(800)
    await shot(`font-${name.split(' ')[0]}${fallback === false ? '-bare' : ''}-drawer`)
    await page.keyboard.press('s')
    await page.waitForSelector('.drawer', { state: 'detached' })
    assert.equal(await page.locator('.hf-matrix').getAttribute('data-failed'), 'false')
    await checkRack()
    await shot(`font-${name.split(' ')[0]}${fallback === false ? '-bare' : ''}`)
    return page.locator('.hf-display canvas').evaluate((el) => el.toDataURL())
  }
  await pick('Fusion Pixel', true)
  await pick('Fusion Pixel', false)
  const unifont = await pick('Unifont')
  await pick('Ark Pixel', false)
  assert.notEqual(await pick('Ark Pixel', true), unifont)
})

await step('mobile', async () => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForSelector('.stage[data-still=true]')
  await press('下一首')
  await page.waitForSelector('.hf-vfd h2:has-text("群青")')
  await press('停止并回到开头')
  await press('上一首')
  await page.waitForSelector('.hf-vfd h2:has-text("夜に駆ける")')
  await page.waitForSelector('.hf-lines [aria-current=true]')
  await checkCase()
  const rack = await page.locator('.hf-rack').boundingBox()
  assert.ok((await page.locator('.hf-vfd').boundingBox()).y >= rack.y + rack.height)
  await checkRack()
  await shot('mobile')
  await page.route(/\/api\/songs\/[^/]+\/lyrics$/, (route) => route.fulfill({ json: { found: false } }))
  await press('下一首')
  await page.waitForSelector('.hf-blank:has-text("暂无歌词")')
  await press('暂停')
  await paused(true)
  await page.keyboard.press('1')
  await page.waitForSelector('.dock-center')
  await page.click('.style-btn')
  await page.locator('.sp-chip').filter({ hasText: 'CD 机' }).click()
  await page.waitForSelector('.hf-transport')
  assert.equal(await page.locator('.style-picker').count(), 0)
  await setDisplay(1)
  await page.waitForSelector('.hf-display canvas[data-tube]')
  assert.ok((await lit('.hf-display canvas')) > 50)
  await shot('mobile-segments')
})
await finish()
