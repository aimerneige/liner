// Self-contained cabinet regression check. All API traffic is intercepted,
// including shelf edits. Run with node e2e/cabinet-fixture.mjs [screenshot-directory].
import { chromium } from '@playwright/test'
import { createServer } from 'vite'
import { strict as assert } from 'node:assert'
import { readFileSync, mkdirSync } from 'node:fs'

const out = process.argv[2]
if (out) mkdirSync(out, { recursive: true })
const titles = ['Parallel Lines', 'Sea Glass', '花束', 'Fragments', '春の庭', 'After Hours', 'Wind Chimes', 'Polaroid', '陽炎', 'A Room of One’s Own', 'Slow Motion', 'Silver Lake', '蓝色时刻', 'On the Train', 'Time Lapse', '星屑', 'Northern Lights']
const palette = ['ocean', 'cream', 'clay', 'forest', 'midnight', 'mustard', 'charcoal', 'rose', 'sage']
const albums = Array.from({ length: 95 }, (_, i) => ({
  id: String(i), name: titles[i % titles.length], year: 1990 + i % 34, genre: i % 2 ? ['Jazz', 'Jazz', 'JAZZ', 'jazz '][(i >> 1) % 4] : 'Ambient',
  artist: ['North Atlantic', '島田 光', 'June Garden', '水辺', 'The Rain', 'Nina Blake', 'Sofia'][i % 7],
  packaging: {
    caseType: ({ 1: 'fatbox', 3: 'digipak', 5: 'slim', 8: 'sleeve' })[i % 14] ?? 'jewel',
    artworkPalette: palette[(i * 7 + Math.floor(i / 3)) % palette.length],
    obiEnabled: i % 11 === 2,
  },
  coverUrl: '/api/cover/' + i, duration: 2200,
}))
albums[1].packaging.extraDiscs = [{ no: 2, format: 'bd' }]
const insert = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 138 118"><rect width="138" height="118" fill="#168d84"/></svg>'
const trayCard = { kind: 'back_inside', url: 'data:image/svg+xml,' + encodeURIComponent(insert) }
// A list item has no detail assets. The right fold of the outer scan faces the shelf.
albums[6].rightSpineUrl = trayCard.url
const tracks = Array.from({ length: 10 }, (_, i) => ({
  title: ['Departure', 'Bluer Than Blue', 'An Empty Street', 'Last Summer', 'Northbound', 'Offshore', 'Two Moons', 'A Long Way', 'Dawn', 'Epilogue'][i],
  duration: 220, track: i + 1, discNumber: 1, albumId: '0', id: 'track-' + i,
}))
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch()
const errors = []
let savedOrder
let savedItems
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' })
page.setDefaultTimeout(12000)
page.on('console', m => { if (m.type() === 'error') console.error(m.text().slice(0,200)) })
page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
await page.route(url => url.pathname.startsWith('/api/'), route => {
  const path = new URL(route.request().url()).pathname
  const id = Number(path.split('/').at(-1))
  if (path === '/api/albums/1/packaging' && route.request().method() === 'PUT') {
    albums[1].packaging = route.request().postDataJSON()
    return route.fulfill({ json: { packaging: albums[1].packaging } })
  }
  if (path === '/api/shelf/order') {
    const body = route.request().postDataJSON()
    savedItems = body.items
    savedOrder = body.items ? body.items.filter(i => i.album).map(i => i.album) : body.ids
    return route.fulfill({ json: {} })
  }
  if (path.startsWith('/api/cover/')) {
    const body = process.env.CABINET_SVG_DIR
      ? readFileSync(process.env.CABINET_SVG_DIR + '/album-' + String((id + 2) % 24 + 1).padStart(2, '0') + '.svg')
      : '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 500 500"><rect width="500" height="500" fill="#26344b"/><circle cx="250" cy="250" r="145" fill="#d5af76"/></svg>'
    return route.fulfill({ contentType: 'image/svg+xml', body })
  }
  const json = path === '/api/auth/me' ? { username: 'test', isAdmin: true, canEdit: true, connected: true }
    : path === '/api/albums' ? { albums, hasMore: false }
    : path.endsWith('/editions') ? { base: '', split: false, groups: [] }
    : path.startsWith('/api/albums/') ? {
      ...albums[id], original: albums[id], canEdit: true, notes: '', obiText: '',
      assets: id === 1 ? [trayCard] : [], booklet: [], extras: [], photos: [], discs: [{ no: 1, tracks }],
    }
    : {}
  return route.fulfill({ json })
})
const shot = async name => {
  if (out) await page.screenshot({ path: out + '/' + name + '.png' })
}
async function checkTealInsert(selector, position) {
  const png = await page.locator(selector).screenshot()
  const [red, green, blue] = await page.evaluate(async ([data, x]) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + data
    await img.decode()
    const ctx = new OffscreenCanvas(1, 1).getContext('2d')
    ctx.drawImage(img, img.width * x, img.height * .13, 4, 4, 0, 0, 1, 1)
    return Array.from(ctx.getImageData(0, 0, 1, 1).data)
  }, [png.toString('base64'), position])
  assert.ok(green > 80 && blue > 80 && red < 70, selector + ' reveals the teal insert')
}

// Measure in case space, independent of camera perspective and zoom.
async function checkNestedLid() {
  const shell = await page.locator('[data-mesh=jewelCase]').evaluate(async root => {
    const css = el => getComputedStyle(el)
    const mm = parseFloat(css(root).getPropertyValue('--mm'))
    const matrix = el => new DOMMatrixReadOnly(css(el).transform)
    const height = el => parseFloat(css(el).height) / mm
    const width = el => parseFloat(css(el).width) / mm
    // the lid begins beside the raised spine, whose far side slopes away under it
    const spine = parseFloat(css(root).getPropertyValue('--hinge')) / mm
    const ridge = parseFloat(css(root.querySelector('.jc-hinge')).left) / mm + width(root.querySelector('.jc-hinge'))
    const slope = matrix(root.querySelector('.jc-spine-wall'))
    const lean = Math.atan2(slope.m11, -slope.m13) * 180 / Math.PI
    // Each print is positioned by its centre.
    // The inside print's local left edge faces the opening when closed.
    const paperGap = el => parseFloat(css(el).left) / mm - width(el) / 2
    const cover = root.querySelector('.jc-cover')
    const lid = root.querySelector('[data-mesh="frontLid"]')
    const inside = lid.querySelector('.jc-lid-in-paper')
    const stops = [...lid.querySelectorAll('[data-mesh="bookletStop"]')].map(el => ({
      gap: parseFloat(css(el).right) / mm + width(el),
      y: parseFloat(css(el).top) / mm + height(el) / 2,
      rise: -matrix(el).m43 / mm,
    }))
    // from the front inwards: panel, booklet, then the tabs on the far side of the slots
    const coverDepth = -matrix(cover).m43 / mm
    const paperDepth = (matrix(inside).m43 - matrix(inside.parentElement).m43) / mm
    const tabDepth = -matrix(lid.querySelector('.jc-tabs')).m43 / mm
    const slot = parseFloat(css(root).getPropertyValue('--slot-d')) / mm
    const booklet = lid.querySelector('.jc-booklet')
    const leaves = [...booklet.querySelectorAll('.jc-booklet-edge')].map(el =>
      el.matches('.fold, .fore') ? width(el) : height(el))
    const lip = width(lid.querySelector('.jc-lid-flange.right'))
    const sidePrints = [...root.querySelectorAll('.jc-spine-paper, .jc-spine-inside')].map(width)
    const spineTitles = [...root.querySelectorAll('.jc-spine-paper b')].map(el => parseFloat(css(el).fontSize))
    const seams = ['.jc-left', '.jc-right'].flatMap(side => ['front', 'rear'].map(panel =>
      parseFloat(css(root.querySelector(side + ' .jc-edge-seam.' + panel))[(side === '.jc-left') === (panel === 'front') ? 'right' : 'left']) / mm))
    const channel = width(root.querySelector('.jc-inner-edge'))
    // Exercise the entire travel even if both fixture albums get the same seat.
    const seat = Number(css(lid).getPropertyValue('--book-seat'))
    const positions = []
    for (const pos of new Set([seat, -1, 0, 1])) {
      if (pos !== seat) {
        lid.style.setProperty('--book-seat', String(pos))
        // Reduced motion sets a nonzero transition duration even on static paper.
        await Promise.all(lid.getAnimations({ subtree: true })
          .filter(a => a instanceof CSSTransition && ['left', 'right'].includes(a.transitionProperty))
          .map(a => a.finished))
      }
      const fold = paperGap(cover)
      const gap = width(root) - spine - fold - width(cover)
      const insideGap = paperGap(inside)
      const binding = parseFloat(css(booklet).left) / mm - spine
      const edge = parseFloat(css(booklet).right) / mm
      positions.push({ pos, fold, gap, insideGap, binding, edge })
    }
    lid.style.removeProperty('--book-seat')
    const discGaps = [...root.querySelectorAll('.jc-well')].map(well =>
      parseFloat(css(well).right) / mm + (width(well) - width(well.querySelector('.jc-disc'))) / 2)
    const front = matrix(root.querySelector('.jc-lid')).m43 / mm
    const rear = matrix(root.querySelector('.jc-rear')).m43 / mm
    const walls = ['top', 'bottom'].map(edge => {
      const wall = root.querySelector('.jc-lid-flange.' + edge)
      const faceY = side => (parseFloat(css(wall).top) +
        matrix(wall).m32 * matrix(wall.querySelector('.' + side)).m43) / mm
      const inward = y => edge === 'top' ? y : height(root) - y
      const inner = inward(faceY('inner'))
      const gaps = [...root.querySelectorAll('.jc-rear, .jc-tray, .jc-leaf')].map(el =>
        parseFloat(css(el)[edge]) / mm - inner)
      // Sample both skins inside and outside each slot, including beyond the tab.
      const tabs = root.querySelectorAll(edge === 'top' ? '.jc-tab:is(.tl,.tr)' : '.jc-tab:is(.bl,.br)')
      const tabWall = parseFloat(css(root.querySelector('.jc-tabs'))[edge]) / mm
      const slots = [...wall.querySelectorAll('svg path')].flatMap(path =>
        [...tabs].map(tab => {
          const x = (parseFloat(css(tab.parentElement).left) + parseFloat(css(tab).left)) / mm
          const radius = parseFloat(css(root).getPropertyValue('--tab-width')) / (2 * mm)
          const y = lip + slot / 2
          const filled = (dx, dy) => path.isPointInFill(new DOMPoint(x + dx, y + dy))
          return [-1, 1].every(sign =>
            !filled(0, sign * (slot / 2 - .05)) && filled(0, sign * (slot / 2 + .05)) &&
            !filled(sign * (radius + .2), 0) && filled(sign * (radius + 1), 0))
        }))
      // The outer cap is a single uninterrupted plane across the hinge.
      const outer = wall.querySelector('svg.outer')
      const profile = outer.querySelector('path')
      const hinge = parseFloat(css(root).getPropertyValue('--hinge')) / mm
      const pin = wall.querySelector('.jc-pin')
      const socket = root.querySelector('.jc-' + edge + ' .jc-socket')
      const pinDepth = parseFloat(css(pin).top) / mm
      const continuous = parseFloat(css(wall).left) === 0 &&
        [pinDepth, .15].every(y => {
          for (let x = 1; x < hinge + 1; x += .25) {
            if (!profile.isPointInFill(new DOMPoint(x, y))) return false
          }
          return true
        })
      const grip = outer.querySelector('.jc-grip')
      const gradient = outer.querySelector('linearGradient[spreadMethod=repeat]')
      const gripY = grip.y.baseVal.value
      const wallDepth = height(wall)
      const ridged = !wall.querySelector('svg.inner .jc-grip') &&
        Math.abs(gripY - lip) < .02 &&
        Math.abs(grip.x.baseVal.value) < .01 &&
        Math.abs(grip.width.baseVal.value - parseFloat(css(wall).width) / mm) < .01 &&
        gripY >= Math.min(1.2, wallDepth * .12) && gripY <= Math.min(1.5, wallDepth * .16) &&
        Math.abs(gripY + grip.height.baseVal.value - wallDepth * .84) < .01 &&
        gradient.gradientUnits.baseVal === SVGUnitTypes.SVG_UNIT_TYPE_USERSPACEONUSE &&
        gradient.x2.baseVal.value > .5 && gradient.x2.baseVal.value < 1 &&
        gradient.y1.baseVal.value === gradient.y2.baseVal.value
      const fits = parseFloat(css(pin).width) < parseFloat(css(socket).width) && css(socket.parentElement).maskImage !== 'none'
      // The clear barrel must have a silhouette through the smooth spine.
      // Local +Z on both pins points inwards, with the tip hidden from outside.
      const tip = pin.querySelector('.jc-pin-tip')
      const reach = matrix(tip).m43 / mm
      const barrel = [...pin.querySelectorAll('.jc-pin-wall')]
      const inwardPin = (edge === 'top' ? 1 : -1) * matrix(wall).m32 * matrix(pin).m33 > .99 &&
        reach > 2 && css(tip).backfaceVisibility === 'hidden' && barrel.length > 0 &&
        barrel.every(facet => {
          const m = matrix(facet)
          const end = m.m43 / mm + m.m23 * height(facet)
          return parseFloat(css(facet).width) > 0 && m.m43 < 0 && Math.abs(end - reach) < .02
        })
      // Probe each slope, the flat under the pin, and the long straight run.
      // Each sample switches from the lid to the fixed seat at the same depth.
      const seat = socket.parentElement.querySelector('.jc-hinge-seat')
      const ledge = seat.querySelector('path')
      const pivotX = parseFloat(css(root).getPropertyValue('--pivot-x')) / mm
      const mirrored = matrix(seat).m22 === (edge === 'top' ? -1 : 1)
      const mating = mirrored && [
        [.15, .85], [1.1, .92], [2.5, 1], [pivotX - .1, 1],
        [pivotX + .675, .92], [pivotX + 1.5, .84], [hinge + 4, .84],
      ].every(([x, fraction]) => {
        const above = new DOMPoint(x, wallDepth * (fraction - .02))
        const below = new DOMPoint(x, wallDepth * (fraction + .02))
        return profile.isPointInFill(above) && !profile.isPointInFill(below) &&
          !ledge.isPointInFill(above) && ledge.isPointInFill(below)
      })
      const backing = parseFloat(css(root.querySelector('.jc-lid-in'))[edge]) / mm
      return { outer: inward(faceY('outer')), inner, backing, tabWall, gaps, slots, continuous, ridged, fits, inwardPin, mating, depth: -matrix(wall).m23 * height(wall) }
    })
    return { type: root.dataset.caseType, thickness: front - rear, walls, spine, ridge, lean, stops, coverDepth, paperDepth, tabDepth, slot, leaves,
      lip, sidePrints, spineTitles, mm, seams, channel, positions, discGaps }
  })
  if (shell.type === 'jewel') assert.ok(Math.abs(shell.thickness - 10.4) < .01)
  assert.ok(Math.abs(shell.spine - 13) < .05 && shell.ridge > 12 && shell.ridge < shell.spine, 'narrow raised tray spine')
  assert.ok(shell.lean > 10 && shell.lean < 25, 'the side of the spine slopes down to the tray')
  assert.ok(shell.seams.length === 4 && shell.seams.every(gap => Math.abs(gap - shell.lip) < .02), 'front and back panels look equally thick from both sides')
  assert.ok(Math.abs(shell.channel + shell.lip - shell.thickness) < .04, 'the rim meets the inside wall')
  const printWidth = shell.thickness - shell.lip * 2
  assert.equal(shell.sidePrints.length, 4)
  assert.ok(shell.sidePrints.every(w => Math.abs(w - printWidth) < .04), 'spine and return faces fill the housing')
  const titlePx = Math.max(4, shell.mm * 7.5 * 25.4 / 72)
  assert.equal(shell.spineTitles.length, 2)
  assert.ok(shell.spineTitles.every(px => Math.abs(px - titlePx) < .02), 'both sides use 7.5 pt type at case scale')
  assert.ok(Math.abs(shell.coverDepth - shell.lip) < .02, 'the cover lies against the back of the front panel')
  const bookletThickness = shell.paperDepth - shell.coverDepth
  assert.ok(bookletThickness > .3 && bookletThickness < shell.slot, 'the booklet has a body that fits under the tabs')
  assert.equal(shell.leaves.length, 4)
  assert.ok(shell.leaves.every(mm => Math.abs(mm - bookletThickness) < .02), 'its four edges join the cover to the back')
  assert.ok(Math.abs(shell.tabDepth - shell.lip - shell.slot) < .02, 'the tabs stand on the far edge of the slots')
  assert.equal(shell.stops.length, 2)
  assert.ok(shell.stops[0].y < 40 && shell.stops[1].y > 85, 'clear finger space between stops')
  for (const stop of shell.stops) {
    assert.ok(stop.rise > shell.paperDepth && stop.rise < shell.tabDepth, 'stop catches paper without reaching past the tabs')
    assert.ok(Math.abs(stop.gap - 2.5) < .05, 'stop touches the outermost seat')
  }
  for (const { pos, fold, gap, insideGap, binding, edge } of shell.positions) {
    assert.ok([-1, 0, 1].includes(pos))
    assert.ok(Math.abs(fold - (4.5 + pos * 2)) < .05 && Math.abs(gap - (4.5 - pos * 2)) < .05)
    assert.ok(Math.abs(insideGap - gap) < .05, 'mirrored booklet back lines up with the cover')
    assert.ok(Math.abs(binding - fold) < .05 && Math.abs(edge - gap) < .05, 'both edges move with the paper')
  }
  assert.ok(shell.discGaps.every(mm => Math.abs(mm - 4.5) < .05), 'discs stay centred on the tray')
  for (const wall of shell.walls) {
    assert.ok(wall.continuous, 'flange and hinge arm share one continuous outer surface')
    assert.ok(wall.fits, 'moving pin fits inside the fixed bore')
    assert.ok(wall.inwardPin, 'pin barrel runs from the inner wall through the socket to the inward-facing tip')
    assert.ok(wall.ridged, 'outer grip spans the flange and stops before the smooth trapezoidal lip')
    assert.ok(Math.abs(wall.outer) < .02, 'outer flange follows the panel edge')
    assert.ok(Math.abs(wall.backing - wall.inner) < .02, 'booklet backing stops at the inner wall')
    assert.ok(Math.abs(wall.tabWall - wall.inner) < .02, 'the tabs grow from the inner wall')
    assert.ok(wall.gaps.every(gap => gap > .1 && gap < .2), 'base and trays clear the inner flange')
    assert.ok(wall.depth >= .9 * shell.thickness && wall.depth <= .98 * shell.thickness)
    assert.ok(wall.mating, 'the bevelled lid lip meets the fixed hinge seat along both slopes and the flat')
    assert.deepEqual(wall.slots, [true, true, true, true], 'the slots pass through both skins between the front panel and the tabs')
  }
}

// Project the hinges through the real CSS perspective. The pins of the lid must
// stay in their sockets, and so must the bores at the ends of every flip tray's
// spine, even when either is perpendicular to the base.
async function checkCaseGeometry() {
  await checkNestedLid()
  const drift = await page.locator('[data-mesh=hingePivot]').evaluate(pivot => {
    const centre = el => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return [x + width / 2, y + height / 2]
    }
    const base = pivot.parentElement
    const hinges = ['top', 'bottom'].map(edge =>
      [pivot, pivot.querySelector('.' + edge + ' .jc-boss'), base.querySelector('.jc-' + edge + ' .jc-socket')])
    for (const tray of base.querySelectorAll('[data-mesh=flipTray]')) {
      for (const edge of ['top', 'bottom']) {
        hinges.push([tray, tray.querySelector('.jc-spine-end.' + edge + ' circle'), base.querySelector('.jc-' + edge + ' .jc-socket')])
      }
    }
    // nested spines end a little short of the socket
    const play = parseFloat(getComputedStyle(base).getPropertyValue('--mm')) * .4
    let max = 0
    // Move one part at a time. The other parts stay where they are.
    for (const [part, moving, fixed] of hinges) {
      const saved = part.style.transform
      for (const angle of [0, -45, -90, -135, -178]) {
        part.style.transform = 'rotateY(' + angle + 'deg)'
        const [[a, b], [c, d]] = [centre(moving), centre(fixed)]
        max = Math.max(max, Math.hypot(a - c, b - d) - (part === pivot ? 0 : play))
      }
      part.style.transform = saved
    }
    return max
  })
  assert.ok(drift < 1, 'a hinge drifted ' + drift + 'px')
  const well = page.locator('[data-mesh=discWell]').first()
  const flipTrays = await page.locator('[data-mesh=flipTray]').count()
  // every flip tray is one piece with its raised spine; a fixed one stays in the base
  assert.equal(await page.locator('.jc-leaf .jc-hinge').count(), flipTrays)
  assert.equal(await page.locator('.jc-leaf .jc-spine-end circle').count(), flipTrays * 2)
  assert.equal(await page.locator('.jc-tray-spine').count(), flipTrays || 1)
  // each half of a flip tray has four windows; a fixed tray has a moulded rim instead
  assert.equal(await page.locator('.jc-leaf-web mask path[transform], .jc-leaf-web mask path:not([fill])').count(), flipTrays * 8)
  assert.equal(await well.locator('[data-mesh=trayRim] use').count(), flipTrays ? 0 : 4)
  assert.equal(await well.locator('[data-mesh=centerHub] use').count(), 12)
  assert.equal(await page.locator('.jc-tab').count(), 4)
}

// Sampling the intervening frames catches a single layout jump even if a
// subsequent spring lands back in the expected position.
async function checkOrbitEntry(selector) {
  const sample = await page.evaluate(async selector => {
    const face = document.querySelector(selector)
    const before = face.getBoundingClientRect()
    document.querySelector('.cv-views button:last-child').click()
    let drift = 0
    let frames = 0
    const start = performance.now()
    do {
      await new Promise(requestAnimationFrame)
      const rect = face.getBoundingClientRect()
      for (const key of ['x', 'y', 'width', 'height']) {
        drift = Math.max(drift, Math.abs(rect[key] - before[key]))
      }
      frames++
    } while (performance.now() - start < 400 || frames < 4)
    return { drift, frames }
  }, selector)
  await page.waitForSelector('.jc-stage.is-free')
  console.log(selector, sample)
  assert.ok(sample.drift < 1, selector + ' moved when switching to 360°')
}

try {
  await page.goto(server.resolvedUrls.local[0] + 'cabinet')
  await page.waitForSelector('.spine')
  await page.waitForTimeout(1300)
  await shot('shelf')
  const spine = page.locator('.spine')
  const shelfPaper = await spine.first().evaluate(el =>
    parseFloat(getComputedStyle(el.querySelector('.spine-paper')).width) / parseFloat(getComputedStyle(el).width))
  assert.ok(Math.abs(shelfPaper - .7452) < .003, 'the shelf spine leaves the edge of both panels exposed')
  const shelfTitle = index => spine.nth(index).locator('.spine-set b').evaluate(el => parseFloat(getComputedStyle(el).fontSize))
  assert.equal(await shelfTitle(0), 6.5)
  assert.equal(await shelfTitle(1), 6.5, 'a thicker case does not enlarge the title')
  assert.ok(await shelfTitle(5) < 6.5, 'the slim fold limits the title width')
  assert.equal(await spine.nth(6).locator('.spine-paper').getAttribute('src'), albums[6].rightSpineUrl)
  const slots = page.locator('.spine-slot')
  const rows = await slots.evaluateAll(elements => [...new Set(elements.map(el => el.offsetTop))])
  assert.ok(rows.length >= 2)
  const pitch = await page.locator('.shelf-row').evaluate(el => {
    const css = getComputedStyle(el)
    return parseFloat(css.getPropertyValue('--row')) + parseFloat(css.getPropertyValue('--plank'))
  })
  assert.equal(rows[1] - rows[0], pitch)
  assert.ok((await spine.nth(1).boundingBox()).width > (await spine.nth(5).boundingBox()).width * 3)
  await spine.first().focus()
  await page.keyboard.press('ArrowDown')
  assert.equal(await page.evaluate(() => document.activeElement.parentElement.offsetTop), rows[1])
  await page.keyboard.press('Home')
  await spine.nth(12).hover()
  await page.waitForSelector('.cab-lens')
  await page.waitForTimeout(320)
  assert.equal(await page.locator('.cab-lens strong').textContent(), albums[12].name)
  await shot('preview')
  await spine.first().click()
  await page.waitForSelector('.cv')
  await page.waitForSelector('.jc.is-open')
  await page.waitForTimeout(1400)
  await shot('open')
  await checkCaseGeometry()
  const insideWidth = (await page.locator('.jc-lid-in').boundingBox()).width
  assert.equal(await page.locator('.jc.is-open').count(), 1)
  // the lid's outer corners close the case; the rest of it still opens the booklet
  for (const edge of ['top', 'bottom']) {
    const corner = await page.locator('.jc-lid-in .jc-corner.left.' + edge).boundingBox()
    const lid = await page.locator('.jc-lid-in').boundingBox()
    assert.ok(corner.x + corner.width / 2 < lid.x + lid.width * .2, edge + ' corner is on the outer edge')
    const arrow = () => page.locator('.jc-lid-in .jc-corner.left.' + edge).evaluate(el => getComputedStyle(el, '::after').opacity)
    assert.equal(await arrow(), '0', 'the arrow is hidden until hovered')
    await page.mouse.move(corner.x + corner.width / 2, corner.y + corner.height / 2)
    // software rendering can start the fade late
    for (let i = 0; i < 30 && (await arrow()) !== '1'; i++) await page.waitForTimeout(100)
    assert.equal(await arrow(), '1', 'hovering shows the arrow')
    await shot('lid-corner-' + edge)
    await page.mouse.click(corner.x + corner.width / 2, corner.y + corner.height / 2)
    await page.waitForSelector('.jc:not(.is-open)')
    await page.waitForTimeout(1300)
    assert.equal(await page.locator('.jc-corner').count(), 0)
    await page.locator('.cv-views button').nth(1).click()
    await page.waitForTimeout(1500)
  }
  await checkOrbitEntry('.jc-tray')
  await shot('open-orbit')
  const views = page.locator('.cv-views button')
  await views.first().click()
  await page.waitForTimeout(1300)
  // Measure the settled preset, since the entrance spring can still be
  // turning from the spine when a slow renderer samples its first frame.
  assert.ok((await page.locator('.jc-lid-front').boundingBox()).width > insideWidth)
  await shot('front')
  await checkOrbitEntry('.jc-lid-front')
  await views.nth(2).click()
  await page.waitForTimeout(1500)
  await checkOrbitEntry('.jc-rear')
  const rearOrbit = await page.locator('.jc-rear').boundingBox()
  await views.nth(2).click()
  await page.waitForTimeout(400)
  const rearPreset = await page.locator('.jc-rear').boundingBox()
  assert.ok(Math.abs(rearPreset.height - rearOrbit.height) < 1, 'returning to the same face must not lift the case')
  await shot('back')
  const stage = page.locator('.jc-stage')
  const r = await stage.boundingBox()
  const x = r.x + r.width / 2
  const y = r.y + r.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  const rearBefore = await page.locator('.jc-rear').boundingBox()
  await page.mouse.move(x - 6, y)
  await page.waitForSelector('.jc-stage.is-free')
  const rearAfter = await page.locator('.jc-rear').boundingBox()
  assert.ok(Math.abs(rearBefore.height - rearAfter.height) < rearBefore.height * 0.03, 'drag starts at the preset scale')
  await page.mouse.move(x - 76, y - 48, { steps: 15 })
  await page.waitForTimeout(140)
  await page.mouse.up()
  await page.waitForSelector('.jc-stage.is-free')
  await page.waitForTimeout(600)
  await shot('orbit')
  const rear = await page.locator('.jc-rear').boundingBox()
  const toolbar = await page.locator('.cv-orbit-bar').boundingBox()
  assert.ok(rear.y > 0 && rear.y + rear.height < toolbar.y, 'free orbit clears the controls')
  assert.equal(await page.locator('.cv-flying-disc').count(), 0)
  await page.mouse.wheel(0, -110)
  await page.waitForTimeout(350)
  assert.match(await page.locator('.cv-orbit-hint').textContent(), /1\.[1-9]/)
  await page.keyboard.press('Escape')
  await page.waitForSelector('.cv', { state: 'detached' })
  // the spellings of a genre are one choice, and choose all its albums
  const all = await spine.count()
  const pickGenre = async name => {
    await page.click('.page-head [aria-label="全部流派"]')
    await page.click(`.ui-option-label:text-is("${name}")`)
  }
  await page.click('.page-head [aria-label="全部流派"]')
  assert.deepEqual(await page.locator('[role="option"]').allTextContents(), ['全部流派', 'Ambient', 'Jazz'])
  await page.keyboard.press('Escape')
  await pickGenre('Jazz')
  await page.waitForFunction(n => document.querySelectorAll('.shelf .spine').length === n, albums.filter(a => a.genre !== 'Ambient').length)
  await pickGenre('全部流派')
  await page.waitForFunction(n => document.querySelectorAll('.shelf .spine').length === n, all)
  await page.click('.page-head button:has-text("整理唱片柜")')
  await spine.nth(2).hover()
  await page.waitForTimeout(250)
  assert.equal(await page.locator('.cab-lens').count(), 0)
  const dragSpine = async (from, to) => {
    const a = await spine.nth(from).boundingBox()
    const b = await spine.nth(to).boundingBox()
    await page.mouse.move(a.x + a.width / 2, a.y + 90)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width / 2, b.y + 90, { steps: 18 })
    await page.waitForTimeout(250)
    const saved = page.waitForResponse(res => res.url().endsWith('/api/shelf/order'))
    await page.mouse.up()
    await saved
    await page.waitForTimeout(300) // let the spines settle and the drag sensor release clicks
  }
  await dragSpine(6, 9)
  assert.equal(savedOrder?.[9], '6')
  assert.equal(await spine.nth(9).getAttribute('data-spine'), '6')
  // Pick backwards across the reordered spines, leaving one out of the group.
  const batch = page.getByRole('button', { name: '批量移动' })
  const picked = page.locator('.spine[aria-pressed=true]')
  const previous = savedItems
  await batch.click()
  await spine.nth(10).click()
  await spine.nth(7).click({ modifiers: ['Shift'] })
  await spine.nth(8).press('Space')
  assert.deepEqual(await picked.evaluateAll(els => els.map(el => el.dataset.spine)), ['8', '6', '10'])
  assert.equal(savedItems, previous, 'selecting albums does not save or rotate them')
  await shot('arrange-batch')
  await dragSpine(9, 13)
  assert.deepEqual(savedOrder.slice(6, 15), ['7', '9', '11', '12', '13', '8', '6', '10', '14'])
  assert.deepEqual(await spine.evaluateAll(els => els.map(el => el.dataset.spine)), savedOrder)
  assert.equal(await picked.count(), 0)
  await batch.click()
  // clicking lays a case down; flat neighbours pile up
  const flatIds = [await spine.nth(2).getAttribute('data-spine'), await spine.nth(3).getAttribute('data-spine')]
  await spine.nth(2).click()
  await spine.nth(3).focus()
  await page.keyboard.press('r')
  await page.waitForSelector('.shelf-pile .spine-slot.flat >> nth=1')
  assert.equal(await page.locator('.shelf-pile').count(), 1)
  assert.deepEqual(savedItems.slice(2, 4), flatIds.map(album => ({ album, flat: true })))
  const lying = await page.locator('.shelf-pile .spine').first().boundingBox()
  assert.ok(lying.width > lying.height * 5, 'a flat case is wide and low')
  await page.waitForTimeout(400)
  await shot('arrange-pile')
  // a divider, labelled, ending its shelf
  const shelvesBefore = await page.locator('.shelf-row').count()
  await page.click('.page-head button:has-text("添加隔断")')
  await page.waitForSelector('.divider-editor')
  await page.fill('.divider-editor input.input', 'J-Pop')
  await page.check('.divider-editor input[type=checkbox]')
  await page.waitForTimeout(300)
  await shot('arrange-divider')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.divider-editor', { state: 'detached' })
  await page.waitForTimeout(700)
  const divider = savedItems.find(i => i.divider)
  assert.deepEqual(divider, { divider: { label: 'J-Pop', newShelf: true } })
  assert.equal(await page.locator('.shelf-row').count(), shelvesBefore + 1)
  await page.click('.page-head button:has-text("完成整理")')
  assert.equal(await page.locator('.shelf-divider-label').textContent(), 'J-Pop')
  await page.waitForTimeout(500)
  await shot('arranged')
  // a flat case comes out of the pile too
  await page.locator('.shelf-pile .spine').first().click()
  await page.waitForSelector('.jc.is-open')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.cv', { state: 'detached' })
  await spine.nth(3).click()
  await page.waitForSelector('.cv')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.cv', { state: 'detached' })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForTimeout(500)
  await shot('mobile-shelf')
  await spine.first().click()
  await page.waitForSelector('.jc.is-open')
  await page.waitForTimeout(500)
  await shot('mobile-open')
  await checkOrbitEntry('.jc-tray')
  await shot('mobile-orbit')
  for (const face of ['.jc-lid-in', '.jc-tray', '.cv-panel']) {
    const box = await page.locator(face).boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= 390, face + ' fits the viewport')
  }
  await page.keyboard.press('Escape')
  await page.waitForSelector('.cv', { state: 'detached' })
  await spine.nth(1).click()
  await page.waitForSelector('.jc.is-open')
  // Sample the uploaded teal insert outside the disc, through the flip tray.
  await page.locator('.jc-tray-insert').evaluate(img => img.decode())
  await checkCaseGeometry()
  await checkTealInsert('.jc-leaf-face.front', .13)
  await checkTealInsert('.jc-hinge', .5)

  // Simulate the CD already in the player, without streaming audio.
  const readSide = page.locator('.jc-leaf-face.front .cd-read-side')
  assert.equal(await readSide.count(), 0)
  await page.evaluate(async song => {
    const { usePlayer } = await import('/src/store/player.ts')
    usePlayer.setState({ queue: [song], index: 0 })
  }, { ...tracks[0], albumId: '1' })
  await readSide.waitFor()
  // the player appears with the first song, above the navigation
  const player = await page.locator('.mini-player').boundingBox()
  assert.ok(player.y + player.height <= (await page.locator('.mobile-nav').boundingBox()).y + 1)
  assert.equal(await readSide.getAttribute('data-format'), 'bd')
  assert.equal(await readSide.locator('img').count(), 0)
  await shot('multi-read-side')
  await page.locator('.jc-tray-return').click()
  await readSide.waitFor({ state: 'detached' })
  const spineBefore = await page.locator('.jc-hinge').boundingBox()
  await page.locator('.jc-corner.right.top').click()
  await page.waitForSelector('.jc-leaf .jc-corner.left.top')
  assert.equal(await page.locator('.jc-lid-in .jc-corner').count(), 0, 'a turned tray covers the lid corners')
  await page.waitForTimeout(520)
  const turned = await page.locator('.jc-leaf-panel').boundingBox()
  const spineAfter = await page.locator('.jc-hinge').boundingBox()
  const openLid = await page.locator('.jc-lid-in').boundingBox()
  assert.ok(Math.abs(turned.x - openLid.x) < 8 && Math.abs(turned.x + turned.width - openLid.x - openLid.width) < 8,
    'a turned tray lies in the open lid')
  assert.ok(spineAfter.x < spineBefore.x - 2 && spineAfter.x + spineAfter.width > turned.x + turned.width,
    'and has taken its raised spine along')
  await shot('multi')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.cv', { state: 'detached' })
  assert.equal(await page.locator('.spine.pulled').count(), 0)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
  const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
  })
  const target = await page.locator('.spine:not(.flat)').nth(2).boundingBox()
  await touch('touchStart', target.x + target.width / 2, target.y + 60)
  await touch('touchEnd')
  await page.waitForSelector('.jc.is-open')
  assert.equal(await page.locator('.cab-lens').count(), 0)
  const disc = await page.locator('.jc-disc').first().boundingBox()
  const cx = disc.x + disc.width / 2
  const cy = disc.y + disc.height / 2
  await touch('touchStart', cx, cy)
  await touch('touchMove', cx - 45, cy + 15)
  await touch('touchEnd')
  await page.waitForSelector('.jc-stage.is-free')
  assert.equal(await page.locator('.jc-disc.out').count(), 0)
  await page.keyboard.press('Escape')
  await page.waitForSelector('.cv', { state: 'detached' })
  await page.setViewportSize({ width: 844, height: 390 })
  await spine.first().click()
  await page.waitForSelector('.jc.is-open')
  await page.waitForTimeout(480)
  await shot('landscape')
  await checkOrbitEntry('.jc-tray')
  const tray = await page.locator('.jc-tray').boundingBox()
  const panel = await page.locator('.cv-panel').boundingBox()
  assert.ok(tray.x + tray.width <= panel.x && tray.y >= 0, 'landscape case clears track list')
  // Switch materials in the live preview, then reload the persisted selection.
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(server.resolvedUrls.local[0] + 'album/1/edit')
  const types = page.locator('.ed-tray-type button')
  const color = page.locator('#ed-pack .ed-color input')
  const spineTexture = () => page.locator('.jc-hinge').evaluate(el => getComputedStyle(el).backgroundImage)
  await types.first().waitFor()
  assert.equal(await types.first().getAttribute('aria-pressed'), 'true')
  assert.doesNotMatch(await spineTexture(), /repeating-linear-gradient/)
  // View the closed lid straight on. At -20° the deep fatbox spine paper
  // projects across the narrow clear strip and obscures the insert.
  await page.locator('.jc-tray-insert').evaluate(img => img.decode())
  const straightOn = await page.addStyleTag({ content: '.jc { transform: none !important }' })
  await checkTealInsert('.jc-hinge', .5)
  await straightOn.evaluate(el => el.remove())
  await types.last().click()
  assert.equal(await color.inputValue(), '#1a1a1a')
  assert.equal(await page.locator('.jc-tray-insert').count(), 0)
  assert.match(await spineTexture(), /repeating-linear-gradient\(90deg/)
  await color.fill('#b43a62')
  await types.first().click()
  assert.equal(await color.count(), 0)
  await page.locator('.jc-tray-insert').evaluate(img => img.decode())
  const saved = page.waitForResponse(res => res.url().endsWith('/packaging') && res.request().postDataJSON().trayType === 'solid')
  await types.last().click()
  assert.equal(await color.inputValue(), '#b43a62')
  await saved
  await page.reload()
  await page.waitForSelector('.jc[data-tray-type=solid]')
  const plastics = await page.locator('.jc-tray-floor, .jc-hinge, .jc-leaf-web g[mask] > path:first-child').evaluateAll(
    els => els.map(el => getComputedStyle(el)[el.tagName === 'path' ? 'fill' : 'backgroundColor']),
  )
  assert.deepEqual(plastics, Array(4).fill('rgb(180, 58, 98)'))
  await page.locator('.edit-preview-ctl .seg button').nth(1).click()
  await types.last().scrollIntoViewIfNeeded()
  await page.waitForTimeout(950)
  await shot('solid-editor')
  assert.deepEqual(errors, [])
  console.log('Cabinet fixture passed')
} catch (err) {
  await shot('failure')
  throw err
} finally {
  await browser.close()
  await server.close()
}
