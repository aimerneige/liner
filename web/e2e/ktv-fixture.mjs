// just e2e ktv-fixture — the KTV stage once its controls hide: nothing but the
// lyrics is left, and they move down into the room the controls took.
import { chromium, expect } from '@playwright/test'
import { createServer } from 'vite'

const out = process.argv[2]
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch()
const url = server.resolvedUrls.local[0]
const words = (text, start, end) => {
  const chars = [...text]
  const each = (end - start) / chars.length
  return chars.map((c, i) => ({ text: c, start: start + i * each, end: start + (i + 1) * each }))
}
const line = (id, text, start, end, more = {}) => ({ id, text, start, end, lang: 'ja', wordTimed: true, words: words(text, start, end), ...more })
const lines = [
  line(0, '夜の街に光が落ちる', 10, 14, { translation: '光芒洒落在夜晚的街道', romanization: 'yoru no machi ni hikari ga ochiru' }),
  line(1, '静かな星を数えながら', 15, 19, { translation: '一边数着静静的星星', romanization: 'shizuka na hoshi o kazoe nagara' }),
  line(2, '風を待つ', 40, 44, { translation: '等待着风', romanization: 'kaze o matsu' }),
  line(3, '遠くの灯りを探しにいこう', 45, 49, { translation: '去寻找远方的灯火', romanization: 'tooku no akari o sagashi ni ikou' }),
]
try {
  const open = async (options) => {
    const page = await browser.newPage({ locale: 'zh-CN', ...options })
    page.errors = []
    page.on('pageerror', (e) => page.errors.push(e.message))
    await page.route((u) => u.pathname.startsWith('/api/'), (route) => {
      const path = new URL(route.request().url()).pathname
      const json = path === '/api/auth/me' ? { username: 'test', connected: true }
        : path === '/api/albums' ? { albums: [], hasMore: false } : {}
      return route.fulfill({ json })
    })
    await page.routeWebSocket('**/api/devices/connect', () => {})
    await page.goto(url)
    await page.evaluate(async (lines) => {
      localStorage.setItem('liner.mobileView', 'lyrics')
      const { useStore } = await import('/src/lumina/core/store.ts')
      const { usePlayer } = await import('/src/store/player.ts')
      const { engine } = await import('/src/lumina/core/engine.ts')
      let time = 11.6
      Object.defineProperty(engine.audio, 'currentTime', { get: () => time, set: (v) => (time = v) })
      Object.defineProperty(engine.audio, 'duration', { value: 60 })
      engine.time = time
      window.at = (t) => { time = t; engine.time = t }
      window.now = () => time
      window.setPlaying = (playing) => usePlayer.setState({ playing })
      window.setSetting = useStore.getState().setSetting
      useStore.setState({ settings: { ...useStore.getState().settings, style: 'ktv', bgMode: 'palette' } })
      usePlayer.setState({
        queue: [{ id: '1', artist: 'Liner', title: '夜の街', album: '海風', albumId: '', duration: 60 }], index: 0,
        lyrics: { format: 'elrc', lines, meta: {}, hasWordTiming: true, hasTranslation: true },
        lyricsStatus: 'ready', lyricsPayload: { found: true, stored: true }, nowPlayingOpen: true, playing: true,
      })
    }, lines)
    await expect(page.locator('.ktv-row.a .ktv-base')).toBeVisible()
    return page
  }
  const shot = (page, name) => out && page.screenshot({ path: `${out}/${name}.png` })
  const idle = (page) => page.waitForSelector('.app.idle', { timeout: 6000 })
  const settled = (page) => page.waitForTimeout(800)
  /** how far the lyrics end above the bottom of the window */
  const below = (page) => page.evaluate(() => innerHeight - document.querySelector('.ktv-duet').getBoundingClientRect().bottom)
  const opacity = (page, sel) => page.locator(sel).evaluate((el) => +getComputedStyle(el).opacity)

  const stage = async (name, options) => {
    const page = await open(options)
    const { height } = options.viewport
    const dock = page.locator('.dock')
    await settled(page)
    await shot(page, `${name}-controls`)
    expect(await opacity(page, '.ktv-top')).toBe(1)
    const box = await dock.boundingBox()
    expect(await below(page)).toBeGreaterThanOrEqual(height - box.y)
    const size = await page.locator('.ktv-duet').boundingBox()

    // nothing but the lyrics is left, further down and just as large
    await idle(page)
    await settled(page)
    await shot(page, `${name}-hidden`)
    expect(await opacity(page, '.ktv-top')).toBe(0)
    expect(await opacity(page, '.chrome')).toBe(0)
    expect(Math.abs((await below(page)) - Math.max(height * 0.05, 20))).toBeLessThan(2)
    const low = await page.locator('.ktv-duet').boundingBox()
    expect([low.width, low.height].map(Math.round)).toEqual([size.width, size.height].map(Math.round))

    if (options.hasTouch) {
      // the tap that wakes the controls neither jumps to a line nor presses what appears there
      const row = await page.locator('.ktv-row.b .ktv-base').boundingBox()
      await page.touchscreen.tap(row.x + row.width / 2, row.y + row.height / 2)
      await expect(page.locator('.app.idle')).toHaveCount(0)
      await settled(page)
      expect(await page.evaluate(() => window.now())).toBe(11.6)
      expect(await opacity(page, '.ktv-top')).toBe(1)
      await idle(page)
      await settled(page)
      const mode = await page.locator('.mobile-tools button').first().boundingBox()
      await page.touchscreen.tap(mode.x + mode.width / 2, mode.y + mode.height / 2)
      await settled(page)
      await expect(page.locator('.np')).toHaveCount(1)
      await expect(page.locator('.app.idle')).toHaveCount(0)
      // the next one does
      const next = await page.locator('.ktv-row.b .ktv-base').boundingBox()
      await page.touchscreen.tap(next.x + next.width / 2, next.y + next.height / 2)
      await expect.poll(() => page.evaluate(() => window.now())).toBeCloseTo(14.95, 1)
    } else {
      await expect(page.locator('.ktv-row.a')).toHaveCSS('cursor', 'none')
      await page.mouse.move(300, 300)
      await expect(page.locator('.app.idle')).toHaveCount(0)
      // choosing an accompaniment keeps the controls
      await page.locator('.ktv-src-btn').click()
      await page.mouse.move(300, 600)
      await page.waitForTimeout(3600)
      await expect(page.locator('.app.idle')).toHaveCount(0)
      await page.keyboard.press('Escape')
      await expect(page.locator('.ktv-acc-pop')).toHaveCount(0)
      await idle(page)
      // so does pausing
      await page.evaluate(() => window.setPlaying(false))
      await expect(page.locator('.app.idle')).toHaveCount(0)
      await page.evaluate(() => window.setPlaying(true))
    }

    // a long interlude clears the screen, and the next lines come back early
    const rows = page.locator('.ktv-rows')
    await page.evaluate(() => window.at(19.5))
    await expect(page.locator('.ktv-row.b .ktv-base')).toHaveText('静かな星を数えながら')
    await expect(rows).toHaveCSS('opacity', '1')
    await page.evaluate(() => window.at(25))
    await expect(rows).toHaveCSS('opacity', '0')
    await shot(page, `${name}-interlude`)
    await page.evaluate(() => window.at(36))
    await expect(rows).toHaveCSS('opacity', '1')
    await expect(page.locator('.ktv-row.a .ktv-base')).toHaveText('風を待つ')
    await page.evaluate(() => window.at(55))
    await expect(rows).toHaveCSS('opacity', '0')
    expect(page.errors).toEqual([])
    await page.close()
  }
  await Promise.all([
    stage('desktop', { viewport: { width: 1440, height: 900 } }),
    stage('phone', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }),
    stage('landscape', { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }),
  ])
} finally {
  await browser.close()
  await server.close()
}
