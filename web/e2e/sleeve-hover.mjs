// The big sleeve on the album page: its disc shows, slides out on hover, and
// neither of them trembles wherever the mouse rests.
import assert from 'node:assert/strict'
import { login, start } from './lib.mjs'

const { page, shot, step, finish } = await start()
await login(page)
await page.locator('.acard-art').first().click()
await page.waitForSelector('.album-sleeve')
await page.waitForTimeout(1500)

const away = async () => {
  await page.mouse.move(5, 5)
  await page.waitForTimeout(700)
}
await away()
const sleeve = await page.locator('.album-sleeve').boundingBox()
const disc = () => page.locator('.album-sleeve .cd').boundingBox()

await step('disc', async () => {
  const rest = await disc()
  assert(rest.width > sleeve.width * 0.9 && rest.height > sleeve.height * 0.9, `disc is ${rest.width} x ${rest.height}`)
  assert(rest.x + rest.width > sleeve.x + sleeve.width, 'the disc peeks out')
  await shot('rest')
  await page.mouse.move(sleeve.x + sleeve.width / 2, sleeve.y + sleeve.height / 2)
  await page.waitForTimeout(900)
  assert((await disc()).x > rest.x + sleeve.width * 0.1, 'the disc slides out')
  await shot('hover')
})

/** how often hovering starts or ends while the mouse rests on a point */
async function changes(x, y) {
  await away()
  await page.evaluate(() => {
    const el = document.querySelector('.album-sleeve')
    window.hoverChanges = 0
    let last = el.matches(':hover')
    const until = performance.now() + 900
    const tick = () => {
      const now = el.matches(':hover')
      if (now !== last) window.hoverChanges++
      last = now
      if (performance.now() < until) requestAnimationFrame(tick)
    }
    tick()
  })
  for (let i = 0; i < 14; i++) {
    await page.mouse.move(x + (i % 2) * 0.5, y)
    await page.waitForTimeout(60)
  }
  return page.evaluate(() => window.hoverChanges)
}

async function steady(columns) {
  const shaky = []
  for (const fy of [0.15, 0.3, 0.5, 0.75])
    for (const fx of columns) {
      const n = await changes(sleeve.x + sleeve.width * fx, sleeve.y + sleeve.height * fy)
      if (n > 1) shaky.push(`${fx},${fy}: ${n}`)
    }
  assert.equal(shaky.length, 0, 'hover flickers at ' + shaky.join(' '))
}
await step('steady', () => steady([0.5, 0.99, 1.06, 1.12, 1.15]))

await step('click', async () => {
  await page.mouse.move(sleeve.x + sleeve.width / 2, sleeve.y + sleeve.height / 2)
  await page.waitForTimeout(900)
  await page.mouse.click(sleeve.x + sleeve.width * 1.15, sleeve.y + sleeve.height / 2)
  await page.waitForSelector('.album-sleeve.playing')
  // out already while it plays: hovering must not pull it back in
  await away()
  const out = await disc()
  await page.mouse.move(sleeve.x + sleeve.width / 2, sleeve.y + sleeve.height / 2)
  await page.waitForTimeout(900)
  assert(Math.abs((await disc()).x - out.x) < 2, 'the disc stays where it is')
  await shot('playing-hover')
})

await step('steady-playing', async () => {
  if (!(await page.locator('.album-sleeve.playing').count())) await page.locator('.album-actions .btn.primary').click()
  await page.waitForSelector('.album-sleeve.playing')
  await steady([-0.03, 0.99, 1.2, 1.25, 1.28])
})

await finish()
