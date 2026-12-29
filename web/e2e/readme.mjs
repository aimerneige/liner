// The pictures of the README, one set per language, with the music and scans of
// scripts/readme-library.py (see there) instead of the generated test library.
// Then copy dev/e2e/readme/*.jpg to docs/images.
import { readFileSync } from 'node:fs'
import { base, login, out, start, THEME } from './lib.mjs'

const CASE = "It's Time for Adventure!"
const SONG = '荒城の月'
const DECK = '故郷'

// Both in the public domain: Kōjō no Tsuki, words by Doi Bansui (1901), and
// Furusato, words by Takano Tatsuyuki (1914). The translations were written
// for these pictures.
const FURUSATO = [
  ['兎追いしかの山', 'usagi oishi kano yama', 'The hills where I chased the hare', '曾追逐野兔的那座山'],
  ['小鮒釣りしかの川', 'kobuna tsurishi kano kawa', 'The stream where I fished for carp', '曾垂钓小鱼的那条河'],
  ['夢は今もめぐりて', 'yume wa ima mo megurite', 'My dreams still wander back there', '至今仍在梦里萦回'],
  ['忘れがたき故郷', 'wasuregataki furusato', 'The home I cannot forget', '难以忘怀的故乡'],
  ['如何にいます父母', 'ika ni imasu chichihaha', 'Father, mother, how are you now', '父母如今是否安好'],
  ['恙なしや友がき', 'tsutsuganashi ya tomogaki', 'Are my old friends safe and well', '旧友可都平安无恙'],
]
const KOJO = [
  ['春高楼の花の宴', 'haru kōrō no hana no en', 'Spring: a feast of blossoms in the high tower', '春日高楼，花下设宴'],
  ['巡る盃影さして', 'meguru sakazuki kage sashite', 'Moonlight falls on the cup as it goes round', '杯盏传递，月影映入'],
  ['千代の松が枝分け出でし', 'chiyo no matsugae wakeideshi', 'Through the boughs of ancient pines it came', '曾穿过千年松枝的清辉'],
  ['昔の光今いずこ', 'mukashi no hikari ima izuko', 'The light of those days, where is it now?', '昔日的月光，如今何在'],
  ['秋陣営の霜の色', 'aki jin’ei no shimo no iro', 'Autumn: the colour of frost upon the camp', '秋日军营，霜色如雪'],
  ['鳴き行く雁の数見せて', 'nakiyuku kari no kazu misete', 'It showed the wild geese crying as they passed', '照见声声远去的雁影'],
  ['植うる剣に照り沿いし', 'uuru tsurugi ni terisoishi', 'And gleamed along the rows of planted swords', '曾映在林立的刀剑上'],
  ['昔の光今いずこ', 'mukashi no hikari ima izuko', 'The light of those days, where is it now?', '昔日的月光，如今何在'],
]
const stamp = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${(s % 60).toFixed(2).padStart(5, '0')}`
const START = 4
const EACH = 8
const plain = (lines, n) => lines.map((l, i) => `[${stamp(START + i * EACH)}]${l[n]}`).join('\n')
const words = (lines) =>
  lines
    .map(([text], i) => {
      const from = START + i * EACH
      const step = (EACH - 1) / [...text].length
      return `[${stamp(from)}]` + [...text].map((c, k) => `<${stamp(from + k * step)}>${c}`).join('') + `<${stamp(from + EACH - 1)}>`
    })
    .join('\n')

const SETS = [
  { locale: 'en', suffix: '', lang: 'en', column: 2 },
  { locale: 'zh-CN', suffix: '.zh-CN', lang: 'zh-CN', column: 3 },
  { locale: 'ja', suffix: '.ja', lang: 'en', column: 2 },
]

const { page: first, errors, finish } = await start()
await login(first)
// the scans of the album that is opened, and two volumes in one box
await first.evaluate(
  async ([scans, name, boxed]) => {
    const { albums } = await (await fetch('/api/albums?type=alphabeticalByName&size=200')).json()
    const id = albums.find((a) => a.name === name).id
    for (const [kind, data] of scans) {
      const f = new FormData()
      f.set('kind', kind)
      if (kind === 'disc') f.set('disc', '1')
      f.set('file', await (await fetch(data)).blob(), kind + '.jpg')
      const r = await fetch(`/api/albums/${id}/assets`, { method: 'POST', body: f })
      if (!r.ok) throw new Error(`${kind}: ${await r.text()}`)
    }
    const set = albums.filter((a) => a.name.startsWith(boxed)).map((a) => a.id)
    const r = await fetch('/api/shelf/order', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: albums.map((a) => ({ album: a.id })), boxes: [{ id: 'set', name: boxed, albums: set }] }),
    })
    if (!r.ok) throw new Error(await r.text())
  },
  [['booklet_back', 'disc', 'back_inside'].map((k) => [k, 'data:image/jpeg;base64,' + readFileSync(`/art/${k}.jpg`, 'base64')]), CASE, 'The Adventure Goes On'],
)
await first.close()
const browser = first.context().browser()

async function take({ locale, suffix, lang, column }) {
  const open = async (viewport, touch = false) => {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1.5, hasTouch: touch, isMobile: touch, locale, colorScheme: THEME, serviceWorkers: 'block' })
    page.on('pageerror', (e) => errors.push(`${locale}: ${e.message}`))
    await page.addInitScript((l) => localStorage.setItem('liner.locale', l), locale)
    await page.route('**/api/lyrics/search?*', (route) => route.fulfill({ json: { candidates: [] } }))
    await login(page)
    const { albums } = await page.evaluate(() => fetch('/api/albums?type=alphabeticalByName&size=200').then((r) => r.json()))
    const id = (name) => albums.find((a) => a.name === name).id
    for (const [name, lines] of [[SONG, KOJO], [DECK, FURUSATO]]) {
      const album = await page.evaluate((i) => fetch(`/api/albums/${i}`).then((r) => r.json()), id(name))
      await page.route(new RegExp(`/api/songs/${album.discs[0].tracks[0].id}/lyrics$`), (route) =>
        route.request().method() !== 'GET'
          ? route.abort()
          : route.fulfill({
              json: { found: true, stored: true, source: 'manual', format: 'elrc', content: words(lines), translations: [{ lang, content: plain(lines, column) }], romaji: plain(lines, 1), offsetMs: 0, instrumental: false },
            }),
      )
    }
    const play = async (name, style, at) => {
      await page.goto(`${base}/album/${id(name)}`)
      await page.waitForSelector('.track')
      await page.locator('.track').first().click()
      await page.waitForFunction(() => window.__engine.audio.currentTime > 0.3)
      await page.click(touch ? '.mini-player .pb-left' : '.pb-art')
      if (touch) await page.click('.mobile-artwork button')
      await page.waitForSelector('.lumina .stage')
      if (style) {
        await page.click('.style-btn')
        await page.click(`.sp-chip[data-style="${style}"]`)
        await page.waitForSelector('.hf-transport')
      }
      await page.waitForSelector('.stage-layer:not([data-out])')
      await page.evaluate((t) => window.__engine.seek(t), at)
      await page.waitForTimeout(3200)
    }
    const shot = async (name) => {
      await page.screenshot({ path: `${out}/${name}${suffix}.jpg`, type: 'jpeg', quality: 80 })
      console.log('shot', name + suffix)
    }
    return { page, id, play, shot }
  }

  const { page, id, play, shot } = await open({ width: 1080, height: 800 }) // two full shelves
  await page.goto(base + '/cabinet')
  await page.waitForSelector('.spine')
  await page.waitForTimeout(2500)
  await shot('cabinet')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.waitForTimeout(500)
  await page.click(`[data-spine="${id(CASE)}"]`)
  await page.waitForTimeout(5000)
  await shot('jewel-case')
  await play(SONG, '', START + 2 * EACH)
  await page.mouse.move(700, 5)
  await shot('now-playing')
  await play(DECK, 'cd', 30)
  await shot('cd-player')
  await page.close()

  const phone = await open({ width: 390, height: 844 }, true)
  await phone.play(SONG, '', START + 2 * EACH)
  await phone.shot('mobile-lyrics')
  await phone.page.close()
}

for (const r of await Promise.allSettled(SETS.map(take))) if (r.status === 'rejected') errors.push(r.reason.message)
await finish()
