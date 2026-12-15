// Close-ups of the rack's three VFDs at several device pixel ratios, in both
// deck modes, for judging sharpness and contrast by eye.
import { login, mockLyrics, start, out, LOCALE, THEME } from './lib.mjs'

const { page: first, step, finish } = await start()
await first.close()
const browser = first.context().browser()
for (const dpr of [1, 1.5, 2, 3]) {
  await step('dpr' + dpr, async () => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: dpr, locale: LOCALE, colorScheme: THEME })
    await mockLyrics(page)
    await login(page)
    await page.locator('.acard').filter({ hasText: 'The Book' }).first().locator('.acard-art').click()
    await page.click('.album-actions .btn.primary')
    await page.click('.pb-art')
    await page.waitForSelector('.lumina .stage:has-text("夜の街")')
    await page.click('.style-btn')
    await page.click('.sp-chip[data-style="cd"]')
    await page.waitForSelector('.hf-transport')
    await page.waitForSelector('.curtain', { state: 'hidden' })
    await page.waitForTimeout(2500)
    const grab = async (sel, name) => page.locator(sel).screenshot({ path: `${out}/${name}-${dpr}.png`, animations: 'disabled' })
    for (const mode of [0, 1]) {
      await page.keyboard.press('s')
      await page.locator('.cd-display-mode button').nth(mode).click()
      await page.keyboard.press('s')
      await page.waitForSelector('.drawer', { state: 'detached' })
      await page.waitForTimeout(500)
      await grab('.hf-display', mode ? 'deck-seg' : 'deck-dot')
    }
    await grab('.hf-analyzer .hf-screen', 'analyzer')
    await grab('.hf-vfd', 'monitor')
    await page.close()
  })
}
await finish()
