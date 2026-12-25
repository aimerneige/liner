// The disc buttons under an album's sleeve: the track list goes to the disc
// picked, and clicking the sleeve's disc changes over to it while another plays.
//   LINER_PASS=... node e2e/disc-pick.mjs out/   (see lib.mjs)
import { login, start } from './lib.mjs'

// low enough that the second disc starts below the window
const { page, shot, step, finish } = await start({ viewport: { width: 1280, height: 480 } })
await login(page)

const pick = (no) => page.click(`.album-stage .disc-pick button:has-text("DISC ${no}")`)
const badge = () => page.textContent('.disc-badge.on')
const discTop = (no) => page.evaluate((id) => document.getElementById(id).getBoundingClientRect().top, `disc-${no}`)
/** The disc of the track marked as current. */
const playingDisc = (no) => page.waitForSelector(`#disc-${no} .track.current`, { timeout: 10000 })
// by position: the disc turns under the mouse, which Playwright's stability check waits for
const clickDisc = async () => {
  const b = await page.locator('.album-sleeve').boundingBox()
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
  await page.waitForTimeout(900)
  await page.mouse.click(b.x + b.width * 1.15, b.y + b.height / 2)
}

await step('scroll', async () => {
  await page.click('.acard:has-text("The Book") .acard-cover')
  await page.waitForSelector('.album-stage .disc-pick')
  await page.waitForTimeout(900)
  const before = await discTop(2)
  await pick(2)
  await page.waitForTimeout(1200)
  const after = await discTop(2)
  if (!(after < before - 20)) throw new Error(`the list did not move to disc 2: ${before} -> ${after}`)
  if ((await badge()) !== 'DISC 2') throw new Error('disc 2 is not marked: ' + (await badge()))
  await shot('p1-disc2')
})

await step('change-over', async () => {
  await page.click('.album-actions .btn.primary')
  await playingDisc(1)
  await page.waitForTimeout(600)
  await pick(2)
  await page.waitForTimeout(1200)
  await clickDisc()
  await playingDisc(2)
  await shot('p2-playing-disc2')
  // the disc that plays: pause, not start over
  await clickDisc()
  await page.waitForSelector('.album-sleeve:not(.playing)', { timeout: 5000 })
  await playingDisc(2)
})

await finish()
