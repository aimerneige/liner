// Cutting printed sheets: one scan of the back insert becomes three pictures, a
// booklet spread two, and the paper outer case appears only when switched on.
import assert from 'node:assert/strict'
import { base, login, out, start } from './lib.mjs'

const { page, open, errors, shot, step, finish } = await start()

/** a scan with a white margin and a solid colour per panel; sizes in mm, 8 px each */
const scan = (p, panels, height, margin = 0) =>
  p
    .evaluate(
      ({ panels, height, margin }) => {
        const px = 8
        const c = document.createElement('canvas')
        c.width = (panels.reduce((a, [w]) => a + w, 0) + margin * 2) * px
        c.height = (height + margin * 2) * px
        const g = c.getContext('2d')
        g.fillStyle = '#fff'
        g.fillRect(0, 0, c.width, c.height)
        let x = margin * px
        for (const [w, color, text] of panels) {
          g.fillStyle = color
          g.fillRect(x, margin * px, w * px, height * px)
          g.fillStyle = '#fff'
          g.font = 'bold 70px sans-serif'
          if (w > 40) g.fillText(text, x + 60, c.height / 2)
          x += w * px
        }
        return c.toDataURL('image/png').split(',')[1]
      },
      { panels, height, margin },
    )
    .then((s) => Buffer.from(s, 'base64'))

/** colour of a stored picture near its left edge, right edge and at its top, plus its shape */
const sample = (url) =>
  page.evaluate(async (url) => {
    const i = new Image()
    i.src = url + '?exact=1' // the copies that are shown are compressed
    await i.decode()
    const c = document.createElement('canvas')
    c.width = i.naturalWidth
    c.height = i.naturalHeight
    const g = c.getContext('2d')
    g.drawImage(i, 0, 0)
    const at = (x, y) => '#' + [...g.getImageData(Math.round(x * (c.width - 1)), Math.round(y * (c.height - 1)), 1, 1).data.slice(0, 3)].map((v) => v.toString(16).padStart(2, '0')).join('')
    return { left: at(0.08, 0.1), right: at(0.92, 0.1), top: at(0.5, 0.02), bottom: at(0.5, 0.98), aspect: c.width / c.height }
  }, url)

const detail = () => page.evaluate((id) => fetch('/api/albums/' + id).then((r) => r.json()), id)
const asset = async (kind) => (await detail()).assets.find((a) => a.kind === kind)
const choose = async (kind, buffer, p = page) => {
  // not the inputs of the outer case's top and bottom
  await p.locator(`.ed-sheet[data-sheet=${kind}] input[type=file]:not(.ed-slip-side *)`).setInputFiles({ name: kind + '.png', mimeType: 'image/png', buffer })
  await p.waitForSelector('.cutter .cut-line')
  await p.waitForTimeout(400)
}
/** drag a line to a fraction of the whole scan */
const drag = async (line, to, p = page) => {
  const view = await p.locator('.cut-view').boundingBox()
  const h = await p.locator(`.cut-line[data-line="${line}"]`).boundingBox()
  const down = line === 'top' || line === 'bottom'
  await p.mouse.move(h.x + h.width / 2, h.y + h.height / 2)
  await p.mouse.down()
  await p.mouse.move(down ? view.x + view.width / 2 : view.x + view.width * to, down ? view.y + view.height * to : view.y + view.height / 2, { steps: 6 })
}
const apply = async () => {
  await page.click('.cutter .crop-apply')
  await page.waitForSelector('.cutter', { state: 'detached' })
  await page.waitForFunction(() => !document.querySelector('.ed-sheet .spinner'))
  await page.waitForTimeout(300)
}

await login(page)
await page.click('.acard-art >> nth=0')
await page.waitForSelector('.album-page')
const id = page.url().split('/album/')[1]
await page.goto(`${base}/album/${id}/edit`)
await page.waitForSelector('.ed-sheet')
await page.locator('#ed-art').scrollIntoViewIfNeeded()
await page.waitForTimeout(600)

await step('switches', async () => {
  await shot('1-sheets')
  assert.equal(await page.locator('.ed-sheet[data-sheet=slipcase] .ed-sheet-art').count(), 0, 'no outer case upload until it is switched on')
  assert.equal(await page.locator('.jc-slip').count(), 0)
})

await step('inlay', async () => {
  // 10 mm of white around the insert: the edges have to be dragged in
  const [w, h] = [154 + 20, 118 + 20]
  await choose('inlay', await scan(page, [[8, '#cc2222', ''], [138, '#225599', 'BACK'], [8, '#22aa55', '']], 118, 10))
  assert.equal(await page.locator('.cut-line.fold').count(), 2)
  await drag(0, 10 / w)
  await page.mouse.up()
  await drag(3, 164 / w)
  await page.mouse.up()
  await drag('top', 10 / h)
  await page.mouse.up()
  await drag('bottom', 128 / h)
  await page.mouse.up()
  await drag(1, 18 / w)
  await page.waitForSelector('.cut-loupe')
  await shot('2-cut-inlay')
  await page.mouse.up()
  await drag(2, 156 / w)
  await page.mouse.up()
  await apply()
  const [left, back, right] = [await sample((await asset('spine')).url), await sample((await asset('back')).url), await sample((await asset('spine_right')).url)]
  assert.deepEqual([left.left, left.right, left.top], ['#cc2222', '#cc2222', '#cc2222'])
  assert.deepEqual([back.left, back.right, back.top], ['#225599', '#225599', '#225599'])
  assert.deepEqual([right.left, right.right, right.top], ['#22aa55', '#22aa55', '#22aa55'])
  assert.ok(Math.abs(back.aspect - 138 / 118) < 0.03, 'back aspect ' + back.aspect)
  const mm = (await detail()).packaging.spineWidthMm
  assert.ok(Math.abs(mm - 8) < 0.6, 'spine width from the folds, got ' + mm)
})

await step('recut', async () => {
  await page.click('.ed-sheet[data-sheet=inlay] button:has-text("调整切线")')
  await page.waitForSelector('.cutter .cut-line')
  await page.waitForTimeout(400)
  const at = await page.locator('.cut-line[data-line="1"]').evaluate((e) => parseFloat(e.style.left))
  // the whole scan is back, with its white margin
  assert.ok(Math.abs(at - (18 / 174) * 100) < 0.6, 'fold where it was, got ' + at)
  await shot('3-recut')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.cutter', { state: 'detached' })
})

await step('booklet', async () => {
  const coverUrl = (await detail()).coverUrl
  await choose('booklet', await scan(page, [[120, '#884400', 'BOOKLET BACK'], [120, '#330066', 'FRONT']], 120))
  await shot('4-cut-booklet')
  await apply()
  assert.equal((await sample((await asset('booklet_back')).url)).right, '#884400')
  assert.equal((await sample((await asset('front')).url)).left, '#330066')
  // a single square scan is the front alone
  await choose('booklet', await scan(page, [[120, '#006655', 'FRONT 2']], 120))
  assert.equal(await page.locator('.cut-line.fold').count(), 0)
  await apply()
  const front = await asset('front')
  assert.equal((await sample(front.url)).left, '#006655')
  assert.equal((await sample((await asset('booklet_back')).url)).left, '#884400')
  // the booklet front is printed on the case; the album keeps its own cover
  const d = await detail()
  assert.equal(await asset('cover'), undefined, 'no album cover was made from the booklet')
  assert.equal(d.coverUrl, coverUrl)
  assert.equal(d.caseCoverUrl, front.url)
})

await step('cover', async () => {
  const card = page.locator('.ed-sheet[data-sheet=cover]')
  await card.locator('input[type=file]').setInputFiles({ name: 'cover.png', mimeType: 'image/png', buffer: await scan(page, [[120, '#aa7700', 'COVER']], 120) })
  await page.waitForSelector('.cropper .crop-apply')
  await page.waitForTimeout(400)
  await page.click('.cropper .crop-apply')
  await card.locator('.chip:has-text("已上传")').waitFor({ timeout: 15000 })
  await shot('4b-cover')
  const cover = await asset('cover')
  assert.equal((await sample(cover.url)).left, '#aa7700')
  assert.equal((await detail()).coverUrl, cover.url)
  assert.equal((await sample((await asset('front')).url)).left, '#006655', 'the printed front is left alone')
  await card.locator('button[aria-label^="删除上传"]').click()
  await card.locator('.chip:has-text("来自曲库")').waitFor({ timeout: 15000 })
})

await step('inlay-inside', async () => {
  await choose('inlayInside', await scan(page, [[8, '#aa3300', ''], [138, '#5500aa', 'INSIDE'], [8, '#00aa88', '']], 118))
  assert.equal(await page.locator('.cut-line.fold').count(), 2, 'the inside has its spines too')
  await apply()
  assert.equal((await sample((await asset('spine_inside')).url)).top, '#aa3300')
  assert.equal((await sample((await asset('back_inside')).url)).top, '#5500aa')
  assert.equal((await sample((await asset('spine_right_inside')).url)).top, '#00aa88')
  // one spine on its own replaces only that spine
  await choose('inlay', await scan(page, [[8, '#777700', '']], 118))
  assert.equal(await page.locator('.cut-line.fold').count(), 0)
  await page.click('.cut-layouts button >> nth=2')
  await apply()
  assert.equal((await sample((await asset('spine')).url)).top, '#777700')
  assert.equal((await sample((await asset('spine_right')).url)).top, '#22aa55')
  assert.equal((await sample((await asset('back')).url)).top, '#225599')
  await shot('4c-inlay-inside')
})

await step('obi-and-slipcase', async () => {
  await page.click('.ed-sheet[data-sheet=obi] .ed-check')
  await page.waitForSelector('.ed-sheet[data-sheet=obi] .ed-sheet-art')
  await choose('obi', await scan(page, [[25, '#f2e3a0', ''], [10, '#d04040', ''], [45, '#2b6cb0', 'OBI']], 121))
  await drag(1, 25 / 80)
  await page.mouse.up()
  await drag(2, 35 / 80)
  await page.mouse.up()
  await shot('5-cut-obi')
  await apply()
  const obi = (await detail()).packaging.obiDimensions
  assert.ok(Math.abs(obi.backWidthMm - 25) < 1 && Math.abs(obi.spineWidthMm - 10) < 1 && Math.abs(obi.frontWidthMm - 45) < 1, JSON.stringify(obi))
  // the front flap alone: pasted into the strip, the back flap stays
  await choose('obi', await scan(page, [[50, '#aa00aa', 'NEW']], 121))
  await page.click('.cut-layouts button >> nth=3')
  await page.waitForTimeout(300)
  await apply()
  const strip = await sample((await asset('obi')).url)
  assert.deepEqual([strip.left, strip.right], ['#f2e3a0', '#aa00aa'])
  const obi2 = (await detail()).packaging.obiDimensions
  assert.ok(Math.abs(obi2.frontWidthMm - 50) < 1.5 && Math.abs(obi2.backWidthMm - 25) < 1, JSON.stringify(obi2))

  await page.click('.ed-sheet[data-sheet=slipcase] .ed-check')
  await page.waitForSelector('.ed-sheet[data-sheet=slipcase] .ed-sheet-art')
  await page.waitForTimeout(700)
  await shot('6-slipcase-no-scan')
  await choose('slipcase', await scan(page, [[143, '#551133', 'SLIP BACK'], [12, '#ffcc00', ''], [143, '#117788', 'SLIP FRONT']], 126))
  await shot('7-cut-slipcase')
  await apply()
  const p = (await detail()).packaging
  assert.equal(p.slipcaseEnabled, true)
  assert.ok(Math.abs(p.slipcaseFolds[0] - 143 / 298) < 0.01, JSON.stringify(p.slipcaseFolds))
  assert.ok(Math.abs(p.spineWidthMm - 8) < 0.6, 'other settings kept')
  // the front alone
  await choose('slipcase', await scan(page, [[143, '#123456', 'NEW FRONT']], 126))
  await page.click('.cut-layouts button >> nth=3')
  await page.waitForTimeout(300)
  await apply()
  const slip = await sample((await asset('slipcase')).url)
  assert.deepEqual([slip.left, slip.right], ['#551133', '#123456'])
  const folds = (await detail()).packaging.slipcaseFolds
  assert.ok(Math.abs(folds[0] - 143 / 298) < 0.01, JSON.stringify(folds))
  await page.waitForTimeout(700)
  await shot('8-editor-done')
})

await step('slipcase sides', async () => {
  const card = page.locator('.ed-sheet[data-sheet=slipcase]')
  const face = (side) => page.locator(`.jc-slip-face.${side}`).first()
  // a colour for both, until one gets a scan of its own
  const hex = card.locator('.ed-slip-color input:not([type=color])')
  await hex.fill('#118822')
  await hex.blur()
  await page.waitForTimeout(1200)
  assert.equal((await detail()).packaging.slipcaseColor, '#118822')
  for (const side of ['top', 'bottom']) assert.equal(await face(side).evaluate((e) => getComputedStyle(e).backgroundColor), 'rgb(17, 136, 34)')
  for (const [side, colour] of [['Top', '#cc5500'], ['Bottom', '#5500cc']]) {
    await card.locator(`[data-side=slipcase${side}] input[type=file]`).setInputFiles({ name: side + '.png', mimeType: 'image/png', buffer: await scan(page, [[143, colour, side.toUpperCase()]], 12) })
    await page.waitForSelector('.cutter .cut-line')
    await page.waitForTimeout(400)
    if (side === 'Top') await shot('8b-cut-slipcase-top')
    await apply()
    assert.equal((await sample((await asset('slipcase_' + side.toLowerCase())).url)).top, colour)
    await face(side.toLowerCase()).locator('img').waitFor({ state: 'attached' })
  }
  await card.locator('.ed-slip-sides').scrollIntoViewIfNeeded()
  await shot('8c-slipcase-sides')
  assert.deepEqual((await sample((await asset('slipcase')).url)).left, '#551133', 'the other sides are left alone')
  await card.locator('[data-side=slipcaseBottom] button[aria-label^="删除上传"]').click()
  await page.waitForFunction(() => !document.querySelector('.jc-slip-face.bottom img'))
  assert.equal(await asset('slipcase_bottom'), undefined)
})

await step('arrow keys during a drag', async () => {
  await choose('obi', await scan(page, [[25, '#f2e3a0', ''], [10, '#d04040', ''], [45, '#2b6cb0', 'OBI']], 121))
  const fold = page.locator('.cut-line[data-line="1"]')
  const at = async () => Number(await fold.evaluate((e) => parseFloat(e.style.left)))
  await drag(1, 0.3)
  const before = await at()
  await page.keyboard.press('ArrowRight')
  const nudged = await at()
  assert.ok(Math.abs(nudged - before - 0.1) < 0.01, `${before} -> ${nudged}`)
  const box = await fold.boundingBox()
  await page.mouse.move(box.x + 60, box.y + box.height / 2, { steps: 4 })
  assert.equal(await at(), nudged, 'the mouse is locked until it is let go')
  assert.equal(await page.locator('.cut-loupe').count(), 1)
  await page.mouse.up()
  await drag(1, 0.35)
  await page.mouse.up()
  assert.ok(Math.abs((await at()) - 35) < 1, 'and moves the line again after that')
  await page.click('.cutter .crop-actions div .btn >> nth=0')
  await page.waitForSelector('.cutter', { state: 'detached' })
})

await step('obi on the other side', async () => {
  const look = async (name) => {
    for (const [view, label] of [['front', '正面'], ['back', '背面']]) {
      await page.click(`.edit-preview-ctl .seg button:has-text("${label}")`)
      await page.waitForTimeout(1300)
      await shot(`8d-obi-${name}-${view}`)
    }
  }
  const reversed = page.locator('.ed-obi-reversed input')
  await reversed.check()
  await page.waitForSelector('.edit-preview .jc-slip-face.mouth .jc-obi-spine')
  await page.waitForTimeout(700)
  assert.equal((await detail()).packaging.obiReversed, true)
  await look('slipcase')
  await page.click('.ed-sheet[data-sheet=slipcase] .ed-check')
  await page.waitForSelector('.edit-preview .jc-right .jc-obi-spine')
  assert.equal(await page.locator('.edit-preview .jc-rear .jc-obi[data-part=front]').count(), 1)
  await look('jewel')
  await page.click('.ed-sheet[data-sheet=slipcase] .ed-check')
  await page.waitForSelector('.edit-preview .jc-slip')
  await reversed.uncheck()
  await page.waitForSelector('.edit-preview .jc-slip-face.spine .jc-obi-spine')
  await page.waitForTimeout(700)
  assert.equal((await detail()).packaging.obiReversed, undefined)
  await page.click('.edit-preview-ctl .seg button:has-text("正面")')
})

await step('reversed obi on the shelf', async () => {
  const before = (await detail()).packaging
  const put = (p) =>
    page.evaluate(
      ([id, body]) => fetch(`/api/albums/${id}/packaging`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body }).then((r) => r.status),
      [id, JSON.stringify({ ...before, ...p })],
    )
  const cabinet = await open()
  await login(cabinet)
  const spine = cabinet.locator(`[data-spine="${decodeURIComponent(id)}"]`)
  for (const [name, p] of [
    ['normal', { slipcaseEnabled: false }],
    ['jewel', { obiReversed: true, slipcaseEnabled: false }],
    ['slipcase', { obiReversed: true, slipcaseEnabled: true }],
    ['digipak', { obiReversed: true, slipcaseEnabled: false, caseType: 'digipak' }],
    ['sleeve', { obiReversed: true, slipcaseEnabled: false, caseType: 'sleeve' }],
  ]) {
    assert.equal(await put(p), 200)
    await cabinet.goto(`${base}/cabinet`)
    await spine.locator('.spine-obi').waitFor()
    await spine.scrollIntoViewIfNeeded()
    await cabinet.waitForTimeout(1200)
    const b = await spine.boundingBox()
    await cabinet.screenshot({ path: `${out}/8f-shelf-${name}.png`, clip: { x: Math.max(0, b.x - 60), y: b.y - 20, width: 160, height: b.height + 40 } })
    if (name !== 'normal' && name !== 'jewel' && name !== 'slipcase') continue
    // it leaves the shelf with the side that was showing towards the viewer
    await spine.click()
    await cabinet.waitForSelector('.cv .jc')
    const strip = name === 'normal' ? '.jc-left' : name === 'jewel' ? '.jc-right' : '.mouth'
    await cabinet.waitForSelector(`.cv ${strip} .jc-obi-spine`)
    const yaw = () => cabinet.locator('.cv .jc').evaluate((e) => Math.sign(new DOMMatrix(getComputedStyle(e).transform).m31))
    // in its outer case it stays shut
    if (name !== 'slipcase') await cabinet.waitForSelector('.cv .jc.is-open')
    await cabinet.waitForTimeout(1500)
    if (name !== 'slipcase') {
      // the lid never moves through the strip: gone before it lifts, back once it is down
      for (const [label, opens] of [['正面', false], ['打开', true]]) {
        const watch = cabinet.evaluate(
          () =>
            new Promise((done) => {
              const seen = { worst: 0, moved: 0, strip: 0 }
              const from = performance.now()
              const tick = () => {
                const m = new DOMMatrix(getComputedStyle(document.querySelector('.cv .jc-pivot')).transform)
                const angle = Math.abs((Math.atan2(m.m13, m.m11) * 180) / Math.PI)
                const strip = Math.max(...[...document.querySelectorAll('.cv .jc-obi')].map((e) => Number(getComputedStyle(e).opacity)))
                if (angle > 4) seen.worst = Math.max(seen.worst, strip)
                seen.moved = Math.max(seen.moved, angle)
                seen.strip = strip
                if (performance.now() - from > 2600) return done(seen)
                requestAnimationFrame(tick)
              }
              tick()
            }),
        )
        await cabinet.click(`.cv-views button:has-text("${label}")`)
        const seen = await watch
        console.log(name, label, JSON.stringify(seen))
        assert.ok(seen.moved > 170 && seen.worst < 0.05, `${name} ${label}: ${JSON.stringify(seen)}`)
        assert.equal(seen.strip, opens ? 0 : 1)
      }
    }
    // set back, it turns to that side again
    await cabinet.keyboard.press('Escape')
    await cabinet.waitForTimeout(400)
    assert.equal(await yaw(), name === 'normal' ? 1 : -1, name)
    await cabinet.screenshot({ path: `${out}/8g-putback-${name}.png` })
    await cabinet.waitForSelector('.cv', { state: 'detached' })
  }
  await cabinet.close()
  assert.equal(await put({}), 200)
})

await step('level line for a disc', async () => {
  await page.locator('.ed-slot input[type=file]').first().setInputFiles({ name: 'disc.png', mimeType: 'image/png', buffer: await scan(page, [[120, '#334488', 'DISC']], 120) })
  await page.waitForSelector('.cropper .crop-disc-rim')
  assert.equal(await page.locator('.crop-guide').count(), 0, 'only when asked for')
  await page.locator('.crop-guide-toggle input').check()
  const line = page.locator('.crop-guide')
  const stage = await page.locator('.crop-stage').boundingBox()
  const middle = await line.boundingBox()
  assert.ok(Math.abs(middle.y - stage.y - stage.height / 2) < 2)
  const grip = await page.locator('.crop-guide i').boundingBox()
  await page.mouse.move(grip.x + 20, grip.y + 12)
  await page.mouse.down()
  await page.mouse.move(grip.x + 20, stage.y + stage.height * 0.3, { steps: 4 })
  await page.mouse.up()
  assert.ok(Math.abs((await line.boundingBox()).y - stage.y - stage.height * 0.3) < 3)
  await shot('8e-disc-guide')
  await page.click('.cropper .crop-actions div .btn >> nth=0')
  await page.waitForSelector('.cropper', { state: 'detached' })
})

await step('pages', async () => {
  const spread = await scan(page, [[120, '#aa0000', 'LEFT'], [120, '#0000aa', 'RIGHT']], 120)
  const single = await scan(page, [[120, '#00aa00', 'SINGLE']], 120)
  const before = (await detail()).booklet.length
  await page.locator('#ed-booklet input[type=file]').setInputFiles([
    { name: 'spread.png', mimeType: 'image/png', buffer: spread },
    { name: 'single.png', mimeType: 'image/png', buffer: single },
  ])
  await page.waitForSelector('.cutter .cut-line.fold')
  await page.waitForTimeout(400)
  await shot('9-cut-pages')
  await page.click('.cutter .crop-apply')
  await page.waitForSelector('.cutter header p:text-is("single.png")')
  await page.waitForTimeout(400)
  await page.click('.cutter .crop-apply')
  await page.waitForSelector('.cutter', { state: 'detached' })
  await page.waitForTimeout(800)
  const pages = (await detail()).booklet.slice(before)
  assert.equal(pages.length, 3)
  const colours = []
  for (const x of pages) colours.push((await sample(x.imageUrl)).top)
  assert.deepEqual(colours, ['#aa0000', '#0000aa', '#00aa00'])
})

await step('pages from the top', async () => {
  // a booklet opening top to bottom: its inside (the lyrics) is scanned unfolded,
  // one page above the other, each two-tone so a page turned the wrong way would show
  await page.locator('#ed-booklet button[aria-label="翻开方向"]').click()
  await page.getByRole('option', { name: '上下翻开' }).click()
  await page.waitForTimeout(600)
  const spread = await page
    .evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 960
      c.height = 1920
      const g = c.getContext('2d')
      ;['#aa0000', '#ffaa00', '#0000aa', '#00aaaa'].forEach((colour, i) => {
        g.fillStyle = colour
        g.fillRect(0, i * 480, 960, 480)
      })
      return c.toDataURL('image/png').split(',')[1]
    })
    .then((s) => Buffer.from(s, 'base64'))
  const before = (await detail()).booklet.length
  await page.locator('#ed-booklet input[type=file]').setInputFiles({ name: 'top.png', mimeType: 'image/png', buffer: spread })
  await page.waitForSelector('.cutter .cut-line.fold')
  await page.waitForSelector('.cutter .cut-view.stacked') // seen as scanned, folds running across
  await page.waitForTimeout(400)
  await shot('9b-cut-pages-top')
  await page.click('.cutter .crop-apply')
  await page.waitForSelector('.cutter', { state: 'detached' })
  await page.waitForTimeout(800)
  const pages = (await detail()).booklet.slice(before)
  assert.equal(pages.length, 2)
  const seen = []
  for (const x of pages) {
    const s = await sample(x.imageUrl)
    seen.push([s.top, s.bottom, Math.round(s.aspect * 10) / 10])
  }
  assert.deepEqual(seen, [['#aa0000', '#ffaa00', 1], ['#0000aa', '#00aaaa', 1]])
  // it still lies upright in the case, so its back shows upside down inside the lid
  await page.waitForSelector('.jc-lid-in-paper[data-turn="180"] img')
  const turned = await page.locator('.jc-lid-in-paper img').first().evaluate((img) => getComputedStyle(img).rotate)
  assert.equal(turned, '180deg')
  // the outer case is still on: it comes off first, and only then does the case open
  await page.click('.edit-preview-ctl .seg button:has-text("打开")')
  await page.waitForTimeout(900)
  assert.equal(await page.locator('.edit-preview .jc.slip-off:not(.is-open)').count(), 1, 'only the outer case came off')
  await page.click('.edit-preview-ctl .seg button:has-text("打开")')
  await page.waitForSelector('.edit-preview .jc.is-open')
  await page.waitForTimeout(1600)
  await shot('9c-lid-turned')
  const turn = page.locator('.ed-sheet[data-sheet=booklet] .ed-back-turn .crop-rotate')
  await turn.nth(1).click()
  await page.waitForSelector('.jc-lid-in-paper[data-turn="270"]')
  await turn.nth(1).click()
  await page.waitForSelector('.ed-back-turn .chip:text-is("0°")')
  assert.equal(await page.locator('.jc-lid-in-paper[data-turn]').count(), 0)
  await page.locator('#ed-booklet button[aria-label="翻开方向"]').click()
  await page.getByRole('option', { name: '左右翻开' }).click()
  await page.waitForTimeout(600)
})

await step('booklet sheet from the top', async () => {
  // the booklet's outer sheet scanned unfolded: creased below the cover, so the
  // front is above the back; each two-tone
  await page.click('.edit-preview-ctl .seg button:has-text("正面")')
  const sheet = await page
    .evaluate(() => {
      const c = document.createElement('canvas')
      c.width = 960
      c.height = 1920
      const g = c.getContext('2d')
      ;['#330066', '#7744aa', '#884400', '#cc8844'].forEach((colour, i) => {
        g.fillStyle = colour
        g.fillRect(0, i * 480, 960, 480)
      })
      return c.toDataURL('image/png').split(',')[1]
    })
    .then((s) => Buffer.from(s, 'base64'))
  await choose('booklet', sheet)
  await page.waitForSelector('.cutter .cut-view.stacked')
  await page.waitForSelector('.cutter .cut-arrange button[aria-pressed=true]:has-text("上下排列")')
  await shot('9d-cut-booklet-stacked')
  // the fold runs across the screen, halfway down
  const view = await page.locator('.cut-view').boundingBox()
  const fold = await page.locator('.cut-line.fold').boundingBox()
  assert.ok(fold.width > fold.height * 4, 'the fold line runs across')
  assert.ok(Math.abs(fold.y + fold.height / 2 - (view.y + view.height / 2)) < 4, 'the fold is halfway down')
  await page.click('.cutter .crop-apply')
  await page.waitForSelector('.cutter', { state: 'detached' })
  await page.waitForTimeout(800)
  const back = await sample((await asset('booklet_back')).url)
  const front = await sample((await asset('front')).url)
  assert.deepEqual([back.top, back.bottom, front.top, front.bottom], ['#884400', '#cc8844', '#330066', '#7744aa'])
  // its back shows upside down in the lid, and the case opens to show it
  await page.waitForSelector('.ed-back-turn .chip:text-is("180°")')
  await page.waitForSelector('.jc-lid-in-paper[data-turn="180"]')
  await page.waitForSelector('.edit-preview-ctl .seg button.on:has-text("打开")')
  await page.waitForTimeout(1400)
  await shot('9e-lid-after-stacked-cut')
})

await step('why scans failed', async () => {
  const release = '11111111-1111-4111-8111-111111111111'
  const why = 'cover art archive: HTTP 503 Service Unavailable from https://coverartarchive.org/release/' + release
  await page.route(`**/api/albums/${id}`, async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, json: { ...(await res.json()), releaseId: release } })
  })
  await page.route(`**/api/albums/${id}/release`, (route) =>
    route.fulfill({ json: { release: { id: release, title: 'T', artist: 'A', labels: [], catalogNo: [], media: [], songs: {} } } }))
  await page.route(`**/api/albums/${id}/release/scans*`, (route) => route.fulfill({ status: 502, json: { code: 'scansFailed', error: why } }))
  await page.goto(`${base}/album/${id}/edit`)
  await page.click('button:has-text("获取扫描图")')
  const box = page.locator('.error-detail')
  await box.waitFor()
  assert.equal(await box.locator('code').count(), 0, 'folded away at first')
  await box.locator('button').click()
  assert.equal(await box.locator('code').textContent(), why)
  await page.waitForTimeout(400)
  await box.scrollIntoViewIfNeeded()
  await shot('9f-scan-error')
  // the answer made up above is no error of the page
  const expected = errors.findIndex((e) => e.includes('502'))
  if (expected >= 0) errors.splice(expected, 1)
  await page.unrouteAll({ behavior: 'wait' })
})

await step('cabinet', async () => {
  await page.goto(`${base}/album/${id}`)
  await page.click('button:has-text("在唱片柜中查看")')
  await page.waitForSelector('.cv')
  await page.waitForTimeout(900)
  await shot('10-flying-out')
  await page.waitForTimeout(2200)
  // it waits in its outer case; that comes off first, the next click opens the lid
  const slipOn = page.locator('.cv .jc.has-slip:not(.slip-off)')
  const slipOff = page.locator('.cv .jc.slip-off:not(.is-open)')
  const isOpen = page.locator('.cv .jc.is-open')
  const button = page.locator('.cv-slip-btn')
  assert.equal(await slipOn.count(), 1, 'nothing opens by itself')
  await shot('11-in-slipcase')
  await page.locator('.cv .jc-lid-front').click()
  await page.waitForTimeout(1200)
  assert.equal(await slipOff.count(), 1, 'the first click takes the outer case off')
  await shot('12-slipcase-off')
  await page.locator('.cv .jc-lid-front').click()
  await isOpen.waitFor()
  assert.ok(await button.isDisabled(), 'the outer case goes on a closed case')
  assert.equal(await page.locator('.cv .jc-spine-inside img').count(), 2, 'the inside of both spines is in the case')
  await page.waitForTimeout(500)
  await shot('12b-opening')
  await page.waitForTimeout(900)
  await page.click('.cv-views button:has-text("正面")')
  await page.waitForTimeout(1600)
  assert.equal(await slipOff.count(), 1, 'closing the lid leaves the outer case off')
  await button.click()
  await page.waitForTimeout(700)
  assert.equal(await slipOn.count(), 1)
  // the same two steps with the view buttons, from the back
  await page.click('.cv-views button:has-text("背面")')
  await page.waitForTimeout(1300)
  await page.click('.cv-views button:has-text("打开")')
  await page.waitForTimeout(1200)
  assert.equal(await slipOff.count(), 1)
  await page.click('.cv-views button:has-text("打开")')
  await isOpen.waitFor()
  await page.click('.cv-views button:has-text("正面")')
  await page.waitForTimeout(1200)
  await button.click()
  await page.click('.cv-views button:has-text("360°")')
  await page.waitForTimeout(700)
  // and in 360°
  const lid = page.locator('.cv-orbit-bar button').first()
  await lid.click()
  await page.waitForTimeout(900)
  assert.equal(await slipOff.count(), 1)
  await lid.click()
  await isOpen.waitFor()
  await lid.click()
  await page.waitForTimeout(1000)
  await button.click()
  await page.waitForTimeout(700)
  assert.equal(await slipOn.count(), 1)
  const box = await page.locator('.cv-frame').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2 + 30, { steps: 6 })
  await page.waitForTimeout(150)
  await page.mouse.up()
  await page.waitForTimeout(600)
  await shot('13-slipcase-orbit')
  // from above: the scan of the top; from below: paper in the chosen colour
  for (const [name, dy] of [['13c-from-above', 150], ['13d-from-below', -300]]) {
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + dy, { steps: 8 })
    await page.waitForTimeout(150)
    await page.mouse.up()
    await page.waitForTimeout(700)
    await shot(name)
  }
  assert.equal(await page.locator('.cv .jc-slip .jc-obi').count(), 3, 'the OBI is around the outer case')
  assert.equal(await page.locator('.cv .jc-obi').count(), 3, 'and nowhere else')
  // it comes off by itself, leaving the outer case
  await page.click('.cv-orbit-bar button:has-text("取下纸带")')
  await page.waitForTimeout(600)
  await shot('13b-obi-off')
  await page.click('.cv-orbit-bar button:has-text("套上纸带")')
  await page.waitForTimeout(500)
  await button.click()
  await page.waitForTimeout(220)
  await shot('14-sliding-off')
  await page.waitForTimeout(800)
  assert.equal(await page.locator('.cv .jc-slip-face.front').evaluate((e) => getComputedStyle(e).opacity), '0')
  await shot('15-slipcase-off')
  assert.ok(await page.locator('.cv-orbit-bar button:has-text("套上纸带")').isDisabled(), 'no OBI without the outer case')
  await page.click('.cv-views button:has-text("背面")')
  await page.waitForTimeout(1300)
  await page.keyboard.press('Escape')
  await page.waitForSelector('.cv', { state: 'detached' })
  await page.waitForTimeout(500)
  assert.equal(await page.locator('.spine-slip').count(), 1)
  assert.equal(await page.locator('.spine-slip + .spine-obi').count(), 1, 'OBI over the outer case on the shelf')
  await shot('16-shelf')
})

await step('slipcase in the inspector, and playing through it', async () => {
  await page.goto(`${base}/album/${id}`)
  await page.click('button:has-text("在唱片柜中查看")')
  await page.waitForSelector('.cv')
  await page.waitForTimeout(2500)
  await page.click('.cv-views button:has-text("360°")')
  await page.click('.cv-orbit-bar button:is([title="打开全屏 360° 检视台"], [data-tip="打开全屏 360° 检视台"])')
  await page.waitForSelector('.ci .jc.has-slip:not(.slip-off)')
  await page.keyboard.press('o')
  await page.waitForTimeout(900)
  assert.equal(await page.locator('.ci .jc.slip-off:not(.is-open)').count(), 1, 'O takes the outer case off')
  await page.keyboard.press('o')
  await page.waitForSelector('.ci .jc.is-open')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.ci', { state: 'detached' })
  // play does both by itself, one after the other: the lid stays down until the paper is clear
  await page.click('.cv-views button:has-text("正面")')
  await page.waitForTimeout(1200)
  assert.equal(await page.locator('.cv .jc.has-slip:not(.slip-off)').count(), 1)
  const moved = page.evaluate(
    () =>
      new Promise((done) => {
        const pivot = document.querySelector('.cv .jc-pivot')
        const at = () => new DOMMatrix(getComputedStyle(pivot).transform).m11
        let off
        const tick = () => {
          const now = performance.now()
          if (!off && document.querySelector('.cv .jc.slip-off')) off = now
          if (off && (at() < 0.995 || now - off > 4000)) return done(now - off)
          requestAnimationFrame(tick)
        }
        tick()
      }),
  )
  await page.click('.cv-actions .btn.primary')
  const ms = await moved
  assert.ok(ms > 480 && ms < 2000, `the lid moved ${Math.round(ms)} ms after the outer case`)
  await page.waitForSelector('.cv .jc.is-open')
  await page.waitForSelector('.cv .jc-disc.out', { state: 'attached', timeout: 8000 })
  await page.waitForTimeout(1500)
  await shot('16b-played')
  await page.locator('.cv-actions .btn.primary').click()
  await page.keyboard.press('Escape')
  await page.waitForSelector('.cv', { state: 'detached' })
})

await step('switched-off', async () => {
  await page.goto(`${base}/album/${id}/edit`)
  await page.click('.ed-sheet[data-sheet=slipcase] .ed-check')
  await page.waitForSelector('.ed-sheet[data-sheet=slipcase].off')
  assert.ok(await asset('slipcase'), 'the scan is kept for later')
  await page.goto(`${base}/album/${id}`)
  await page.click('button:has-text("在唱片柜中查看")')
  await page.waitForSelector('.cv')
  await page.waitForTimeout(2500)
  await page.click('.cv-views button:has-text("360°")')
  assert.equal(await page.locator('.cv button:has-text("外壳")').count(), 0, 'no button without an outer case')
  // open, the inside of each spine faces into the case
  if (!(await page.locator('.cv .jc.is-open').count())) await page.click('.cv-orbit-bar button:has-text("开盒")')
  await page.waitForSelector('.cv .jc.is-open')
  await page.waitForTimeout(1500)
  const box = await page.locator('.cv-frame').boundingBox()
  for (const [name, dx] of [['19-inside-right-spine', -70], ['20-inside-left-spine', 70]]) {
    await page.click('.cv-orbit-bar button:has-text("重置")')
    await page.waitForTimeout(900)
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + dx, box.y + box.height / 2 + 20, { steps: 8 })
    await page.mouse.up()
    await page.waitForTimeout(700)
    await shot(name)
  }
})

await step('phone', async () => {
  const phone = await open({ width: 390, height: 844 })
  await login(phone)
  await phone.goto(`${base}/album/${id}/edit`)
  await phone.waitForSelector('.ed-sheet')
  await phone.locator('.ed-sheet[data-sheet=inlay]').scrollIntoViewIfNeeded()
  await shot('17-phone-sheets', phone)
  await choose('inlay', await scan(phone, [[7, '#cc2222', ''], [138, '#225599', 'BACK'], [7, '#22aa55', '']], 118), phone)
  await drag(1, 7 / 152, phone)
  await shot('18-phone-cut', phone)
  await phone.mouse.up()
  const off = await phone.evaluate(() => document.querySelector('.cutter').scrollWidth - document.querySelector('.cutter').clientWidth)
  assert.ok(off <= 1, 'the dialog does not scroll sideways: ' + off)
})

await finish()
