// The player bar's audio-path badge and panel: source format, delivery
// (original file or FLAC transcode), volume and output rate.
//   LINER_PASS=... node e2e/audio-chain.mjs out-dir   (see lib.mjs)
import { login, start } from './lib.mjs'

const { page, open, step, shot, finish } = await start()
await login(page)

const song = await page.evaluate(async () => {
  const { albums } = await fetch('/api/albums?type=newest&size=1').then((r) => r.json())
  return (await fetch(`/api/albums/${albums[0].id}`).then((r) => r.json())).discs[0].tracks[0]
})

const queue = async (p, volume) => {
  await p.evaluate(
    ({ s, volume }) => {
      localStorage.setItem('liner.pos', '0')
      localStorage.setItem('liner.player', JSON.stringify({ queue: [s], index: 0, volume, repeat: 'off' }))
    },
    { s: song, volume },
  )
  await p.reload()
  await p.waitForFunction(() => !!window.__engine)
  await p.locator('.chain-badge').waitFor()
}
const panelText = (p) => p.locator('.chain-panel').innerText()
const expect = (text, part) => {
  if (!text.includes(part)) throw new Error(`panel lacks "${part}": ${text}`)
}

await step('before-play', async () => {
  await queue(page, 1)
  const badge = await page.locator('.chain-badge').innerText()
  if (!badge.startsWith(song.suffix.toUpperCase())) throw new Error(`badge "${badge}" for ${song.suffix}`)
  await page.locator('.chain-badge').click()
  const text = await panelText(page)
  expect(text, '原始文件，未转码')
  expect(text, '开始播放后可知')
  expect(text, '无损')
})

await step('playing', async () => {
  await page.keyboard.press('Escape')
  await page.locator('.chain-panel').waitFor({ state: 'detached' })
  await page.keyboard.press('Space')
  await page.waitForFunction(() => window.__engine.audio.currentTime > 0.3, null, { timeout: 15000 })
  await page.locator('.chain-badge').click()
  const text = await panelText(page)
  expect(text, '音量 100%')
  if (text.includes('开始播放后可知')) throw new Error('output rate still unknown while playing')
  await shot('chain-lossless')
  // the track list and the path share the space above the bar
  await page.getByRole('button', { name: '曲目列表' }).click()
  await page.locator('.chain-panel').waitFor({ state: 'detached' })
  await page.locator('.queue').waitFor()
  await page.keyboard.press('Escape')
})

await step('transcoded', async () => {
  await page.evaluate(() => {
    const a = window.__engine.audio
    a.src = a.getAttribute('src') + '?format=flac'
    return a.play()
  })
  await page.waitForFunction(() => window.__engine.audio.currentTime > 0.3, null, { timeout: 20000 })
  await page.locator('.chain-badge').click()
  expect(await panelText(page), '无损转码为 FLAC')
  await page.keyboard.press('Escape')
})

await step('attenuated', async () => {
  await queue(page, 0.5)
  await page.locator('.chain-badge').click()
  expect(await panelText(page), '-6.0 dB')
})

await step('mobile', async () => {
  const m = await open({ width: 390, height: 844 })
  await login(m)
  await queue(m, 1)
  const badge = (await m.locator('.chain-badge').innerText()).trim()
  if (badge !== song.suffix.toUpperCase()) throw new Error(`mobile badge "${badge}"`)
  await m.locator('.chain-badge').click()
  await m.locator('.chain-panel').waitFor()
  await shot('chain-mobile', m)
})

await finish()
