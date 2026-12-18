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
  const booklet = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, title: 'Panel ' + i, text: 'Lyrics', position: i }))
  await page.route(url => url.pathname.startsWith('/api/'), route => {
    const path = new URL(route.request().url()).pathname
    if (path === '/api/albums/1/packaging') {
      album.packaging = route.request().postDataJSON()
      return route.fulfill({ json: { packaging: album.packaging } })
    }
    const json = path === '/api/auth/me' ? { username: 'test', isAdmin: true, canEdit: true, connected: true }
      : path === '/api/albums' ? { albums: [album], hasMore: false }
      : path === '/api/albums/1' ? {
        ...album, original: album, canEdit: true, notes: '', obiText: '', photos: [], extras: [],
        assets: [{ kind: 'booklet_back', url: '/api/back.svg' }], booklet, discs: [{ no: 1, tracks: [] }],
      } : {}
    if (path === '/api/back.svg') return route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120"/>' })
    return route.fulfill({ json })
  })
  await page.goto(server.resolvedUrls.local[0] + 'album/1/edit')
  const preview = page.getByRole('button', { name: '预览歌词本' })
  const binding = page.locator('#ed-booklet button[aria-label="装订方式"]')
  await expect(binding).toContainText('骑马钉')
  await preview.click()
  await expect(page.locator('.bk-spread')).toHaveClass(/closed-left/)
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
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
  await expect(page.locator('.bk-right h3')).toHaveText('Panel 0')
  await expect(page.locator('.bk-left h3')).toHaveText('Panel 1')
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
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('.bk-count')).toHaveText('3 / 5')
  await page.keyboard.press('Escape')
  expect(errors).toEqual([])
  console.log('Booklet editor and reader passed')
} finally {
  await browser.close()
  await server.close()
}
