// Draws every bitmap of the logo from public/favicon.svg, after a change to it:
// public/icons for the web and desktop/build for the desktop app. Run in the
// Playwright image (see scripts/e2e.sh) or where its Chromium is installed:
//   node scripts/icons.mjs
import { chromium } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'

const web = new URL('..', import.meta.url).pathname
const svg = readFileSync(web + 'public/favicon.svg', 'utf8')
const icons = web + 'public/icons/'
const desktop = web + '../desktop/build/'
mkdirSync(icons, { recursive: true })

const TILE = '#7c5cf5'
// The tile with its round corners, as a share of the picture
const tile = (share) => ({ svg, share, background: 'transparent' })
// Systems cut maskable icons to their own shape, down to a circle of 80%, and
// iOS rounds the corners itself: the tile's colour fills the whole picture.
const filled = { svg, share: 0.9, background: TILE }
// A Mac colours the menu bar icon itself, from its shape alone
const template = {
  svg: svg
    .replace(/<rect id="tile"[^>]*>/, '')
    .replace(/stroke="#\w+"/g, 'stroke="#000"')
    .replace('viewBox="0 0 64 64"', 'viewBox="9 7 48 48"'),
  share: 1,
  background: 'transparent',
}
const PICTURES = [
  [icons + 'icon-192', 192, tile(1)],
  [icons + 'icon-512', 512, tile(1)],
  [icons + 'maskable-192', 192, filled],
  [icons + 'maskable-512', 512, filled],
  [icons + 'apple-touch-icon', 180, filled],
  [desktop + 'icon', 1024, tile(0.86)],
  [desktop + 'tray', 32, tile(1)],
  [desktop + 'trayTemplate', 16, template],
  [desktop + 'trayTemplate@2x', 32, template],
]

const browser = await chromium.launch()
for (const [path, size, look] of PICTURES) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  const src = `data:image/svg+xml;base64,${Buffer.from(look.svg).toString('base64')}`
  await page.setContent(
    `<body style="margin:0;height:100vh;display:grid;place-items:center;background:${look.background}"><img src="${src}" style="width:${look.share * 100}%">`,
  )
  await page.locator('img').evaluate((img) => img.decode())
  await page.screenshot({ path: `${path}.png`, omitBackground: true })
  await page.close()
}
await browser.close()
