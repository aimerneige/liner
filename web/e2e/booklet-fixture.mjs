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
        ...album, original: album, canEdit: true, notes: '', obiText: '', photos: [],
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
  expect(errors).toEqual([])
  console.log('Booklet editor and reader passed')
} finally {
  await browser.close()
  await server.close()
}
