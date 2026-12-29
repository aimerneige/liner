// just e2e lyrics-display-fixture — exercise wrapping with real font metrics,
// no live library, playback or WebGL required.
import { chromium, expect } from '@playwright/test'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false }, logLevel: 'error' })
await server.listen()
const browser = await chromium.launch()
const url = server.resolvedUrls.local[0]
const text = '夜の街で静かな星を数えながら、遠くの灯りを探しにいこう'
const romanization = 'yoru no machi de shizuka na hoshi o kazoe nagara, tooku no akari o sagashi ni ikou'
const translation = '让我们在夜晚的街道上数着静静的星星，一起寻找远方的灯火。'
const lines = Array.from({ length: 10 }, (_, id) => {
  const start = id * 5
  const end = start + 5
  const lead = id === 4 || id === 5 ? text : '風を待つ'
  return { id, text: lead, start, end, lang: 'ja', wordTimed: true, translation, romanization,
    words: [{ text: lead, start, end }] }
})
try {
  const page = await browser.newPage({ locale: 'zh-CN', viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route((url) => url.pathname.startsWith('/api/'), (route) => {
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
    const getContext = HTMLCanvasElement.prototype.getContext
    HTMLCanvasElement.prototype.getContext = function (type, ...args) {
      return type.startsWith('webgl') ? null : getContext.call(this, type, ...args)
    }
    Object.defineProperty(engine.audio, 'currentTime', { value: 22, writable: true })
    engine.time = 22
    window.setSetting = useStore.getState().setSetting
    useStore.setState({ settings: { ...useStore.getState().settings, perf: 'eco', bgMode: 'solid', fontScale: 1.4 } })
    usePlayer.setState({
      queue: [{ id: '1', artist: 'Liner', title: '夜の街', album: '海風', albumId: '', duration: 50 }], index: 0,
      lyrics: { format: 'elrc', lines, meta: {}, hasWordTiming: true, hasTranslation: true },
      lyricsStatus: 'ready', lyricsPayload: { found: true, stored: true }, nowPlayingOpen: true,
    })
  }, lines)
  await expect(page.locator('.ap-line.active')).toBeVisible()
  for (const [style, selector] of Object.entries({
    apple: '.ap-line.active', spotify: '.sp-line.active', vinyl: '.vn-line[aria-current=true]', tape: '.tp-line[aria-current=true]',
    cinema: '.cn-sub', bloom: '.bl-line', live: '.concert-phrase', livehouse: '.concert-phrase', tide: '.td-voice',
    ktv: '.ktv-row.a', space: '.lyr-fb-line', prism: '.lyr-fb-line',
  })) {
    await page.evaluate((id) => window.setSetting('style', id), style)
    const block = page.locator(`.st-${style} ${selector}`)
    await expect(block.locator('.lyr-roman')).toHaveText(romanization)
    await expect(block.locator('.lyr-tr')).toHaveText(translation)
    await page.evaluate(() => document.fonts.ready)
    await expect.poll(() => block.evaluate((el) => {
      const view = el.closest('.ap-view,.sp-box,.vn-scroll,.tp-scroll,.stage').getBoundingClientRect()
      const dock = document.querySelector('.mobile-dock').getBoundingClientRect()
      return [...el.querySelectorAll('.lyr-roman,.lyr-tr,.lt,.sp-text')].every((span) => {
        const r = span.getBoundingClientRect()
        return r.top >= view.top - 1 && r.bottom <= Math.min(view.bottom, dock.top) + 1 &&
          r.left >= view.left - 1 && r.right <= view.right + 1 && r.height > 0
      })
    }), { message: style }).toBe(true)
    if (style === 'ktv') {
      const stack = block.locator('.ktv-stack.wrapped.partial')
      await expect(stack).toBeVisible()
      expect(await stack.evaluate((el) => parseFloat(el.style.getPropertyValue('--row-top')))).toBeGreaterThan(10)
    }
  }
  await page.evaluate(() => window.setSetting('showRoman', false))
  await expect(page.locator('.lyr-fb-line .lyr-roman')).toHaveCount(0)
  await expect(page.locator('.lyr-fb-line .lyr-tr')).toHaveText(translation)

  // A missing bitmap font must not leave a blank display or an off-screen lead.
  await page.route(/ld80-.*\.bin$/, (route) => route.abort())
  await page.evaluate(() => {
    window.setSetting('showRoman', true)
    window.setSetting('style', 'cd')
  })
  const current = page.locator('.hf-matrix[data-failed=true] [aria-current=true]')
  await expect(current.locator('small')).toHaveText(romanization)
  await expect(current.locator('.lyr-tr')).toHaveText(translation)
  await expect(current).toBeInViewport({ ratio: 0.95 })

  // The desktop overlay receives only broadcasts. It must re-fit on resize and
  // follow a paused seek without another tick from the main player.
  await page.setViewportSize({ width: 952, height: 144 })
  await page.goto(url + 'desktop-lyrics.html')
  await expect(page.locator('.dl-line')).toBeVisible()
  await page.evaluate((lines) => {
    const channel = new BroadcastChannel('liner.desktop-lyrics')
    channel.postMessage({ type: 'song', song: null, lines, none: false, accent: '#31defa' })
    window.seek = (time) => channel.postMessage({ type: 'clock', time, at: Date.now(), rate: 1, playing: false })
    window.seek(22)
  }, lines)
  await expect(page.locator('.dl-line')).toHaveText(text)
  await expect(page.locator('.dl-roman')).toHaveText(romanization)
  await expect(page.locator('.dl-below')).toHaveText(translation)
  for (const width of [952, 460, 952]) {
    await page.setViewportSize({ width, height: 144 })
    await expect.poll(() => page.locator('.dl-area').evaluate((area) =>
      area.scrollHeight <= area.clientHeight + 1 && area.scrollWidth <= area.clientWidth + 1,
    )).toBe(true)
  }
  await page.evaluate(() => window.seek(21))
  await expect(page.locator('.dl-line span')).toHaveCSS('--sung', '20%')
  await page.evaluate(() => window.seek(6))
  await expect(page.locator('.dl-line')).toHaveText('風を待つ')
  expect(errors).toEqual([])
} finally {
  await browser.close()
  await server.close()
}
