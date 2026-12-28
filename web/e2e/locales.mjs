// The main pages in the interface languages whose words run longest or need
// their own script (Thai, Russian, Portuguese, Indonesian, German): a
// screenshot of each, and an error for any button or tab cut off by its text.
// Changes nothing on the server.
//   LINER_PASS=... node e2e/locales.mjs out/   (see lib.mjs)
import { base, login, start } from './lib.mjs'

const LOCALES = (process.env.LOCALES ?? 'th ru pt id de').split(' ')
const { page, shot, step, finish, errors } = await start()

await login(page)
await page.click('.acard-art >> nth=0')
await page.waitForSelector('.track')
const album = new URL(page.url()).pathname

/** buttons, tabs and segments whose label is wider than they are */
const cutOff = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('button, .btn, [role=tab], .seg button')]
      .filter((b) => {
        const r = b.getBoundingClientRect()
        return r.width > 0 && r.height > 0 && b.scrollWidth > b.clientWidth + 1 && getComputedStyle(b).overflow !== 'visible'
      })
      .map((b) => (b.textContent || b.getAttribute('aria-label') || '').trim().slice(0, 60))
      .filter(Boolean),
  )

for (const locale of LOCALES) {
  await page.evaluate((l) => localStorage.setItem('liner.locale', l), locale)
  const pages = [
    ['albums', '/'],
    ['cabinet', '/cabinet'],
    ['artists', '/artists'],
    ['stats', '/stats'],
    ['settings', '/settings'],
    ...['server', 'online', 'lyrics', 'ai', 'collection'].map((s) => ['settings-' + s, '/settings/' + s]),
    ...(album ? [['album', album], ['album-edit', album + '/edit']] : []),
  ]
  for (const [name, path] of pages) {
    await step(`${locale}-${name}`, async () => {
      await page.goto(base + path)
      await page.waitForSelector('.shell')
      await page.waitForTimeout(1500)
      const lang = await page.evaluate(() => document.documentElement.lang)
      if (lang !== locale) throw new Error(`html lang is ${lang}`)
      await shot(`${locale}-${name}`)
      const cut = await cutOff()
      if (cut.length) errors.push(`${locale} ${name}: cut off: ${[...new Set(cut)].join(' | ')}`)
    })
  }
}

await finish()
