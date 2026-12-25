// Run from web with node e2e/booklet-fixture.mjs. No live library is used.
import { chromium, expect } from '@playwright/test'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch()
try {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 1280, height: 800 } })
  const errors = []
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message) })
  const album = { id: '1', name: 'Test', artist: 'Test', packaging: { obiEnabled: true } }
  const tinyLyrics = Array.from({ length: 14 }, (_, j) => `${j + 1}. 静かな夜に小さな文字で綴られた歌詞の断片 (Tiny liner note line ${j + 1})`).join('\n')
  const booklet = [
    { id: 1, title: 'Track 1 · Small Print', text: tinyLyrics, position: 0 },
    { id: 2, title: 'Scan Page', imageUrl: '/api/fine-print.svg', position: 1 },
    { id: 3, title: 'Panel 2', text: 'Lyrics', position: 2 },
    { id: 4, title: 'Panel 3', text: 'Lyrics', position: 3 },
    { id: 5, title: 'Panel 4', text: 'Lyrics', position: 4 },
  ]
  const finePrintSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200" viewBox="0 0 1200 1200">
    <rect width="1200" height="1200" fill="#f3efe6"/>
    <rect x="48" y="48" width="1104" height="1104" fill="none" stroke="#c8bfa8" stroke-width="2"/>
    <text x="90" y="130" font-family="serif" font-size="38" fill="#231f1a">LINER NOTES &amp; CREDITS</text>
    <text x="90" y="195" font-family="sans-serif" font-size="18" fill="#3a332b">Produced by Studio Liner · Recorded at Hall A, Tokyo 2026</text>
    <text x="90" y="245" font-family="sans-serif" font-size="15" fill="#4e463d">1. Midnight Rain (4:12) — Words &amp; Music: A. Sato / Arr: K. Tanaka</text>
    <text x="90" y="280" font-family="sans-serif" font-size="15" fill="#4e463d">2. Glass Harmonics (3:48) — Bass: R. Takahashi / Drums: M. Suzuki</text>
    <text x="90" y="315" font-family="sans-serif" font-size="15" fill="#4e463d">3. Paper Fold (5:01) — Piano: H. Watanabe / Strings: Ensemble Nord</text>
    <circle cx="600" cy="680" r="240" fill="none" stroke="#2c2620" stroke-width="2" stroke-dasharray="6 6"/>
    <text x="600" y="672" text-anchor="middle" font-family="serif" font-size="22" fill="#231f1a">MICRO PRINT TEST · 1200px</text>
    <text x="600" y="704" text-anchor="middle" font-family="monospace" font-size="14" fill="#5a5046">CAT# LNR-2026-001 · STEREO · JASRAC</text>
  </svg>`
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/albums/1/packaging') {
      album.packaging = route.request().postDataJSON()
      return route.fulfill({ json: { packaging: album.packaging } })
    }
    if (path === '/api/back.svg') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"/>' })
    if (path === '/api/fine-print.svg') return route.fulfill({ contentType: 'image/svg+xml', body: finePrintSvg })
    const json = path === '/api/auth/me' ? { username: 'test', isAdmin: true, canEdit: true, connected: true }
      : path === '/api/albums' ? { albums: [album], hasMore: false }
      : path.endsWith('/editions') ? { base: '', split: false, groups: [] }
      : path === '/api/albums/1' ? {
        ...album, original: album, canEdit: true, notes: '', obiText: '', photos: [], extras: [],
        assets: [{ kind: 'booklet_back', url: '/api/back.svg' }], booklet, discs: [{ no: 1, tracks: [] }],
      } : {}
    return route.fulfill({ json })
  })
  await page.goto(server.resolvedUrls.local[0] + 'album/1/edit')
  const preview = page.getByRole('button', { name: '预览歌词本' })
  const binding = page.locator('#ed-booklet button[aria-label="装订方式"]')
  await expect(binding).toContainText('骑马钉')
  await preview.click()
  await expect(page.locator('.bk-spread')).toHaveClass(/closed-left/)
  // Magnifying glass is off by default.
  const loupeBtn = page.getByRole('button', { name: '放大镜' })
  await expect(loupeBtn).toHaveAttribute('aria-pressed', 'false')
  await expect(page.locator('.bk-loupe-body')).toHaveCount(0)
  // Turn to first open spread (text + high-res scan) and test the magnifying glass.
  await page.keyboard.press('ArrowRight')
  await page.waitForTimeout(800)
  await expect(page.locator('.bk-count')).toHaveText('2–3 / 7')
  await loupeBtn.click()
  await expect(page.locator('.bk-loupe-body')).toHaveCount(1)
  await expect(page.getByRole('button', { name: '关闭放大镜' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.locator('.bk-loupe-zoom-val')).toHaveText('2.5×')
  await page.waitForTimeout(500)
  await page.screenshot({ path: (process.argv[2] ?? '.') + '/booklet-loupe-spread.png' })

  // Drag the magnifying glass across the spread onto the right-page micro-print scan and verify it moves without turning pages.
  const lensBefore = await page.locator('.bk-loupe-aperture').boundingBox()
  const worldBefore = await page.locator('.bk-loupe-world').evaluate((el) => el.style.transform)
  await page.mouse.move(lensBefore.x + lensBefore.width / 2, lensBefore.y + lensBefore.height / 2)
  await page.mouse.down()
  await page.mouse.move(lensBefore.x + lensBefore.width / 2 + 430, lensBefore.y + lensBefore.height / 2 + 55, { steps: 12 })
  await page.mouse.up()
  await page.waitForTimeout(200)
  const lensAfter = await page.locator('.bk-loupe-aperture').boundingBox()
  const worldAfter = await page.locator('.bk-loupe-world').evaluate((el) => el.style.transform)
  expect(Math.abs((lensAfter.x - lensBefore.x) - 430)).toBeLessThan(6)
  expect(Math.abs((lensAfter.y - lensBefore.y) - 55)).toBeLessThan(6)
  expect(worldAfter).not.toEqual(worldBefore)
  await expect(page.locator('.bk-count')).toHaveText('2–3 / 7')

  // Increase magnification via stepper and capture dragged screenshot.
  await page.locator('.bk-loupe-zoom button[aria-label="放大"]').click()
  await expect(page.locator('.bk-loupe-zoom-val')).toHaveText('3.0×')
  await page.waitForTimeout(150)
  await page.screenshot({ path: (process.argv[2] ?? '.') + '/booklet-loupe-dragged.png' })

  // Escape closes the magnifying glass first without closing the booklet.
  await page.keyboard.press('Escape')
  await expect(page.locator('.bk-loupe-body')).toHaveCount(0)
  await expect(page.locator('.bk-spread')).toHaveCount(1)

  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
  await expect(page.locator('.bk-count')).toHaveText('7 / 7')
  await expect(page.locator('.bk-left img')).toHaveAttribute('src', '/api/back.svg')
  await page.keyboard.press('Escape')
  for (const [name, format, rows] of [['风琴折', 'accordion', 1], ['折叠海报', 'sheet', 2]]) {
    await binding.click()
    await page.getByRole('option', { name: new RegExp(name) }).click()
    await expect.poll(() => album.packaging).toEqual({ obiEnabled: true, bookletFormat: format })
    await page.reload()
    await expect(binding).toContainText(name)
    await preview.click()
    await expect(page.locator('.bk-row')).toHaveCount(rows)
    await expect(page.locator('.bk-panel.selectable')).toHaveCount(5)
    await page.locator('.bk-panel').nth(2).click()
    await expect(page.locator('.bk-count')).toHaveText('3 / 5')
    await page.keyboard.press('ArrowRight')
    await expect(page.locator('.bk-count')).toHaveText('4 / 5')
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
  }

  // booklets that open top to bottom: creased below the cover, which swings down;
  // the spread stacks with the earlier page above. An accordion unfolds downward.
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  const opens = page.locator('#ed-booklet button[aria-label="翻开方向"]')
  await expect(opens).toHaveCount(0) // a poster has no one direction
  await binding.click()
  await page.getByRole('option', { name: /骑马钉/ }).click()
  await expect(opens).toContainText('左右翻开')
  await opens.click()
  await page.getByRole('option', { name: '上下翻开' }).click()
  await expect.poll(() => album.packaging).toEqual({ obiEnabled: true, bookletFormat: 'booklet', bookletOpens: 'top' })
  await page.reload()
  await expect(opens).toContainText('上下翻开')
  await preview.click()
  await expect(page.locator('.bk-book.top.wide')).toHaveCount(1)
  await expect(page.locator('.bk-spread')).toHaveClass(/closed-left/)
  // closed, the cover sits above the crease
  await page.waitForTimeout(900) // the book settles in
  const closed = await page.locator('.bk-right').boundingBox()
  const book = await page.locator('.bk-book').boundingBox()
  expect(Math.abs(closed.y + closed.height / 2 - (book.y + book.height / 2))).toBeLessThan(2)
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(250)
  await page.screenshot({ path: (process.argv[2] ?? '.') + '/booklet-top-opening.png' })
  await expect(page.locator('.bk-count')).toHaveText('2–3 / 7')
  await page.waitForTimeout(900)
  const [upper, lower] = await Promise.all([page.locator('.bk-right').boundingBox(), page.locator('.bk-left').boundingBox()])
  expect(Math.abs(upper.x - lower.x)).toBeLessThan(1)
  expect(Math.abs(upper.y + upper.height - lower.y)).toBeLessThan(1)
  await expect(page.locator('.bk-right h3')).toHaveText('Track 1 · Small Print')
  await expect(page.locator('.bk-left img')).toHaveAttribute('src', '/api/fine-print.svg')
  await page.keyboard.press('ArrowDown')
  await page.waitForTimeout(250)
  await page.screenshot({ path: (process.argv[2] ?? '.') + '/booklet-top.png' })
  await page.waitForTimeout(700)
  await expect(page.locator('.bk-count')).toHaveText('4–5 / 7')
  await page.keyboard.press('ArrowUp')
  await expect(page.locator('.bk-count')).toHaveText('2–3 / 7')
  await page.keyboard.press('Escape')
  await binding.click()
  await page.getByRole('option', { name: /风琴折/ }).click()
  await expect.poll(() => album.packaging).toEqual({ obiEnabled: true, bookletFormat: 'accordion', bookletOpens: 'top' })
  await expect(page.locator('#ed-booklet .ed-hint')).toContainText('从上到下')
  await preview.click()
  await expect(page.locator('.bk-row')).toHaveCount(5)
  await expect(page.locator('.bk-panel.selectable')).toHaveCount(5)
  await page.waitForTimeout(1400)
  await page.screenshot({ path: (process.argv[2] ?? '.') + '/accordion-top.png' })
  const rows = await page.locator('.bk-row').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top))
  expect(rows).toEqual([...rows].sort((a, b) => a - b))
  await page.locator('.bk-panel').nth(1).click()
  await expect(page.locator('.bk-count')).toHaveText('2 / 5')
  await page.getByRole('button', { name: '放大镜' }).click()
  await expect(page.locator('.bk-loupe-fold')).toHaveCount(1)
  await page.keyboard.press('Escape')
  await expect(page.locator('.bk-loupe-body')).toHaveCount(0)
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('.bk-count')).toHaveText('3 / 5')
  await page.keyboard.press('Escape')
  expect(errors).toEqual([])
  console.log('Booklet editor and reader passed')
} finally {
  await browser.close()
  await server.close()
}
