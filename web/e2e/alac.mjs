// Plays every song of the library's first album for a moment and seeks in it,
// in Chromium and Firefox. Meant for a library with ALAC / AAC .m4a files.
//   LINER_PASS=... node e2e/alac.mjs   (see lib.mjs)
import { chromium, firefox } from '@playwright/test'
import { LOCALE, PASS, USER, base } from './lib.mjs'

let failed = false

for (const [name, type, opts] of [
  ['chromium', chromium, { args: ['--autoplay-policy=no-user-gesture-required'] }],
  ['firefox', firefox, { firefoxUserPrefs: { 'media.autoplay.default': 0 } }],
]) {
  const browser = await type.launch(opts)
  const page = await browser.newPage({ locale: LOCALE })
  await page.goto(base)
  const status = await page.evaluate(
    (body) => fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).then((r) => r.status),
    JSON.stringify({ username: USER, password: PASS }),
  )
  if (status !== 200) throw new Error(`login failed: HTTP ${status}`)
  const songs = await page.evaluate(async () => {
    const { albums } = await fetch('/api/albums?type=newest&size=1').then((r) => r.json())
    return (await fetch(`/api/albums/${albums[0].id}`).then((r) => r.json())).discs.flatMap((d) => d.tracks)
  })
  for (const song of songs) {
    // a restored queue plus the play button is the same path as a normal play
    await page.evaluate((s) => {
      localStorage.setItem('liner.pos', '0')
      localStorage.setItem('liner.player', JSON.stringify({ queue: [s], index: 0, volume: 0.2, repeat: 'off' }))
    }, song)
    await page.reload()
    await page.waitForFunction(() => !!window.__engine)
    await page.getByText(song.title).first().waitFor()
    await page.waitForTimeout(500)
    const t0 = Date.now()
    await page.keyboard.press('Space')
    const ok = await page
      .waitForFunction(() => window.__engine.audio.currentTime > 0.5, null, { timeout: 15000 })
      .then(() => true, () => false)
    const ms = Date.now() - t0
    const r = await page.evaluate(async () => {
      const a = window.__engine.audio
      const info = { src: a.getAttribute('src'), duration: a.duration, seekable: a.seekable.length ? a.seekable.end(0) : 0 }
      window.__engine.seek(a.duration * 0.75)
      await new Promise((r) => setTimeout(r, 2000))
      return { ...info, after: a.currentTime, paused: a.paused, error: a.error?.message }
    })
    const good = ok && !r.paused && r.after > r.duration * 0.75 + 0.5 && r.after < r.duration * 0.75 + 4
    failed ||= !good
    console.log(good ? 'ok  ' : 'FAIL', name, song.title, song.bitRate, `start ${ms}ms`, JSON.stringify(r))
  }
  await browser.close()
}
process.exit(failed ? 1 : 0)
