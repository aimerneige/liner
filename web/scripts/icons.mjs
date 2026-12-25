// Draws public/icons from public/favicon.svg, after a change to it. Run in the
// Playwright image (see scripts/e2e.sh) or where its Chromium is installed:
//   node scripts/icons.mjs
import { chromium } from '@playwright/test'
import { mkdirSync, readFileSync } from 'node:fs'

const web = new URL('..', import.meta.url).pathname
const disc = `data:image/svg+xml;base64,${readFileSync(web + 'public/favicon.svg').toString('base64')}`
const out = web + 'public/icons/'
mkdirSync(out, { recursive: true })

// Systems cut maskable icons to their own shape, down to a circle of 80%.
// iOS rounds the corners itself and shows transparency as black.
const FILLED = { background: '#0b0b10', disc: '76%' }
const PLAIN = { background: 'transparent', disc: '100%' }
const ICONS = [
  ['icon-192', 192, PLAIN],
  ['icon-512', 512, PLAIN],
  ['maskable-192', 192, FILLED],
  ['maskable-512', 512, FILLED],
  ['apple-touch-icon', 180, FILLED],
]

const browser = await chromium.launch()
for (const [name, size, look] of ICONS) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(
    `<body style="margin:0;height:100vh;display:grid;place-items:center;background:${look.background}"><img src="${disc}" style="width:${look.disc}">`,
  )
  await page.locator('img').evaluate((img) => img.decode())
  await page.screenshot({ path: `${out}${name}.png`, omitBackground: true })
  await page.close()
}
await browser.close()
