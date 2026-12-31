// just e2e idle-fixture — every lyric style once the controls hide: no pointer
// and nothing lit up or named under it, no captions of the scene's own left
// over, and the lyrics in the room the controls took.
import { chromium, expect } from '@playwright/test'
import { createServer } from 'vite'

const out = process.argv[2]
const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
// the 3D scenes need WebGL
const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] })
const url = server.resolvedUrls.local[0]
const STYLES = ['apple', 'ktv', 'spotify', 'space', 'cinema', 'live', 'livehouse', 'tide', 'bloom', 'prism', 'vinyl', 'cd', 'tape']
const texts = [
  ['夜の街に光が落ちる', '光芒洒落在夜晚的街道', 'yoru no machi ni hikari ga ochiru'],
  ['静かな星を数えながら', '一边数着静静的星星', 'shizuka na hoshi o kazoe nagara'],
  ['風を待つ', '等待着风', 'kaze o matsu'],
  ['遠くの灯りを探しにいこう', '去寻找远方的灯火', 'tooku no akari o sagashi ni ikou'],
]
const lines = Array.from({ length: 24 }, (_, id) => {
  const [text, translation, romanization] = texts[id % texts.length]
  const start = 4 + id * 5
  const chars = [...text]
  const words = chars.map((c, i) => ({ text: c, start: start + (i * 4.5) / chars.length, end: start + ((i + 1) * 4.5) / chars.length }))
  return { id, text, start, end: start + 4.5, lang: 'ja', wordTimed: true, words, translation, romanization }
})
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
      const { useStore } = await import('/src/lumina/core/store.ts')
      const { usePlayer } = await import('/src/store/player.ts')
      const { engine } = await import('/src/lumina/core/engine.ts')
      // the middle of the eleventh line
      let time = 56
      Object.defineProperty(engine.audio, 'currentTime', { get: () => time, set: (v) => (time = v) })
      Object.defineProperty(engine.audio, 'duration', { value: 130 })
      engine.time = time
      window.now = () => time
      window.at = (t) => { time = t; engine.time = t }
      window.setStyle = (style) => useStore.getState().setSetting('style', style)
      useStore.setState({ settings: { ...useStore.getState().settings, style: 'apple', bgMode: 'palette' } })
      usePlayer.setState({
        queue: [{ id: '1', artist: 'Liner', title: '夜の街', album: '海風', albumId: '', duration: 130 }], index: 0,
        lyrics: { format: 'elrc', lines, meta: {}, hasWordTiming: true, hasTranslation: true },
        lyricsStatus: 'ready', lyricsPayload: { found: true, stored: true }, nowPlayingOpen: true, playing: true,
      })
    }, lines)
    await expect(page.locator('.ap-line.active')).toBeVisible()
    return page
  }
  const shot = (page, name) => out && page.screenshot({ path: `${out}/${name}.png` })
  const idle = (page) => page.waitForSelector('.app.idle', { timeout: 8000 })
  const settled = (page) => page.waitForTimeout(900)
  const style = async (page, id) => {
    await page.evaluate((id) => window.setStyle(id), id)
    await expect(page.locator(`.stage-layer > :is(.st-${id})`)).toBeVisible({ timeout: 20000 })
  }
  const rect = (page, sel) => page.locator(sel).first().evaluate((el) => {
    const r = el.getBoundingClientRect()
    return { top: r.top, bottom: r.bottom, middle: (r.top + r.bottom) / 2 }
  })
  const opacity = (page, sel) => page.locator(sel).evaluate((el) => +getComputedStyle(el).opacity)

  const desktop = async () => {
    const H = 900
    const page = await open({ viewport: { width: 1440, height: H } })
    const dock = () => rect(page, '.dock')

    // 流光: the pointer rests on the line being sung
    const active = page.locator('.ap-line.active')
    const hover = async () => {
      const box = await active.boundingBox()
      await page.mouse.move(box.x + 60, box.y + box.height / 2)
    }
    const lit = () => active.evaluate((el) => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)')
    await hover()
    await settled(page)
    await expect.poll(lit).toBe(true)
    // the lyrics end above the controls, and none can be clicked beside them
    const room = () => page.locator('.ap-view').evaluate((el) => getComputedStyle(el).getPropertyValue('--ap-room'))
    const lyricAt = (y) => page.evaluate((y) => !!document.elementFromPoint(innerWidth * 0.7, y).closest('.ap-line'), y)
    expect((await rect(page, '.ap-area')).bottom).toBeLessThanOrEqual((await dock()).top)
    expect(await room()).toBe('116px')
    expect([await lyricAt(H * 0.6), await lyricAt(H - 6)]).toEqual([true, false])
    const cover = await rect(page, '.ap-cover-wrap')
    const line = await rect(page, '.ap-line.active')
    await idle(page)
    await settled(page)
    await shot(page, 'apple-hidden')
    // the lyrics run to the bottom of the window, the cover hangs in the middle of it
    expect((await rect(page, '.ap-area')).bottom).toBe(H)
    expect(await room()).toBe('0px')
    expect(await lyricAt(H - 6)).toBe(true)
    // (it has 6% of the window above it and 14% below)
    expect(Math.abs((await rect(page, '.ap-side')).middle - H * 0.54)).toBeLessThan(1)
    expect((await rect(page, '.ap-cover-wrap')).top).toBeGreaterThan(cover.top + 20)
    await expect.poll(async () => (await rect(page, '.ap-line.active')).top).toBeGreaterThan(line.top + 20)
    // and the line under the hidden pointer is not lit up
    await expect.poll(lit).toBe(false)

    // in every style nothing shows a pointer, and the scenes' own captions are gone
    for (const id of STYLES) {
      await style(page, id)
      await page.waitForTimeout(400)
      expect(await page.locator('.app.idle').count(), id).toBe(1)
      expect(await page.evaluate(() =>
        [document.querySelector('.app'), ...document.querySelectorAll('.stage *')].filter((el) => getComputedStyle(el).cursor !== 'none').length,
      ), id).toBe(0)
      if (id === 'spotify') {
        const sung = await page.locator('.sp-line.active').boundingBox()
        await page.mouse.move(sung.x + 40, sung.y + 20)
        await expect(page.locator('.sp-line.active .sp-text')).toHaveCSS('text-decoration-line', 'underline')
        await idle(page)
        await expect(page.locator('.sp-line.active .sp-text')).toHaveCSS('text-decoration-line', 'none')
      }
      if (id === 'space' || id === 'prism') {
        const own = id === 'space' ? ['.sx-meta', '.sx-hint'] : ['.pr-meta', '.pr-hud-right']
        await settled(page)
        for (const sel of own) expect(await opacity(page, sel), sel).toBe(0)
        await shot(page, `${id}-hidden`)
        await page.mouse.move(400, 500)
        await page.mouse.move(420, 520)
        await settled(page)
        for (const sel of own) expect(await opacity(page, sel), sel).toBeGreaterThan(0.3)
        await idle(page)
      }
      if (id === 'vinyl') {
        // a button of the deck under the pointer: neither lit up nor named
        const key = page.locator('.vn-panel button').first()
        await key.hover()
        await expect(page.locator('.ui-tooltip')).toBeVisible()
        await expect(key).not.toHaveCSS('filter', 'none')
        await idle(page)
        await expect(page.locator('.ui-tooltip')).toHaveCount(0)
        await expect(key).toHaveCSS('filter', 'none')
      }
      if (id === 'bloom') {
        // the poem is in the middle of the page, and as large as it was
        await settled(page)
        const low = await page.locator('.bl-poem').boundingBox()
        expect(Math.abs(low.y + low.height / 2 - H / 2)).toBeLessThan(1)
        await shot(page, 'bloom-hidden')
        await page.mouse.move(400, 500)
        await page.mouse.move(420, 520)
        await settled(page)
        const high = await page.locator('.bl-poem').boundingBox()
        expect(high.y + high.height).toBeLessThanOrEqual((await dock()).top)
        expect(Math.round(high.height)).toBe(Math.round(low.height))
        await idle(page)
      }
    }

    // 银幕 in a low window: the subtitles go down to the letterbox
    await page.setViewportSize({ width: 1440, height: 640 })
    await style(page, 'cinema')
    await page.mouse.move(400, 300)
    await page.mouse.move(420, 320)
    await settled(page)
    const held = await rect(page, '.cn-subs')
    expect(held.bottom).toBeLessThanOrEqual((await dock()).top)
    await idle(page)
    await settled(page)
    const bar = (await rect(page, '.cn-bar.bottom')).top
    expect(Math.abs((await rect(page, '.cn-subs')).bottom - (bar - 640 * 0.05))).toBeLessThan(1)
    expect((await rect(page, '.cn-subs')).bottom).toBeGreaterThan(held.bottom + 20)
    await shot(page, 'cinema-low-hidden')
    expect(page.errors).toEqual([])
    await page.close()
  }

  // a tablet: wide enough for the desktop layout, and nothing to hover with
  const tablet = async () => {
    const page = await open({ viewport: { width: 1180, height: 820 }, hasTouch: true })
    const tap = async (sel) => {
      const box = await page.locator(sel).boundingBox()
      await page.touchscreen.tap(box.x + 80, box.y + box.height / 2)
    }
    for (const [id, next] of [['apple', '.ap-line[data-line="11"]'], ['vinyl', '.vn-line[data-line="11"]']]) {
      await style(page, id)
      await idle(page)
      await settled(page)
      // the touch that brings the controls back does not jump to the lyric under it
      await tap(next)
      await expect(page.locator('.app.idle')).toHaveCount(0)
      await settled(page)
      expect(await page.evaluate(() => window.now()), id).toBe(56)
      // the next one does
      await tap(next)
      await expect.poll(() => page.evaluate(() => window.now()), { message: id }).toBeCloseTo(58.95, 1)
      await page.evaluate(() => window.at(56))
    }
    expect(page.errors).toEqual([])
    await page.close()
  }
  await Promise.all([desktop(), tablet()])
} finally {
  await browser.close()
  await server.close()
}
