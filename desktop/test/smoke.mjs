// Runs the desktop client like a new user: picks a folder, plays songs, edits
// a tag while its song plays, quits, comes back, crashes. It drives the real
// windows with Playwright, in a profile and with music of its own.
//
//   node test/smoke.mjs [executable] [screenshot folder]
//
// Without an executable it runs the working copy (npm run compile first).
import { _electron } from '@playwright/test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const executable = process.argv[2] && resolve(process.argv[2])
const shots = resolve(process.argv[3] ?? join(root, 'out/smoke'))
const windows = process.platform === 'win32'
const work = mkdtempSync(join(tmpdir(), 'liner-smoke-'))
const profile = join(work, 'profile')
const music = join(work, 'Müsic 音楽') // paths are not always plain
mkdirSync(shots, { recursive: true })

const os = { win32: 'win', darwin: 'mac' }[process.platform] ?? 'linux'
const bin = !executable
  ? join(root, 'vendor', `${os}-${process.arch}`)
  : os === 'mac'
    ? join(dirname(executable), '../Resources/bin')
    : join(dirname(executable), 'resources/bin')

function song(folder, name, seconds, source, tags, codec) {
  const dir = join(music, folder)
  mkdirSync(dir, { recursive: true })
  const metadata = Object.entries(tags).flatMap(([k, v]) => ['-metadata', `${k}=${v}`])
  execFileSync(join(bin, windows ? 'ffmpeg.exe' : 'ffmpeg'), [
    '-v', 'error', '-f', 'lavfi', '-i', source, '-t', String(seconds), '-ac', '2', ...metadata, '-c:a', codec, join(dir, name),
  ])
}
// long and incompressible: the whole song does not fit into the player's buffer
song('Noise', '01 Long.flac', 240, 'anoisesrc=r=44100:a=0.05', { title: 'Long', artist: 'Smoke', album_artist: 'Smoke', album: 'Noise', track: 1 }, 'flac')
song('Tones', '01 Apple.m4a', 20, 'sine=440:r=44100', { title: 'Apple', artist: 'Smoke', album_artist: 'Smoke', album: 'Tones', track: 1 }, 'alac')

const problems = []
async function launch() {
  const env = { ...process.env, LINER_DESKTOP_PROFILE: profile }
  delete env.ELECTRON_RUN_AS_NODE
  // containers and CI have neither a sandbox helper nor a graphics card
  const args = process.platform === 'linux' ? ['--no-sandbox', '--enable-unsafe-swiftshader'] : ['--enable-unsafe-swiftshader']
  const app = await _electron.launch({ executablePath: executable, args: executable ? args : [root, ...args], env, timeout: 60_000 })
  const page = await app.firstWindow()
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
  return { app, page }
}

/** Liner's and Navidrome's processes of this run. */
function processes() {
  if (windows) {
    const list = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8' })
    return list.split('\n').filter((l) => /^"(navidrome|liner-desktop)\.exe"/i.test(l))
  }
  const list = execFileSync('ps', ['-Ao', 'pid=,stat=,args='], { encoding: 'utf8' })
  return list.split('\n').filter((l) => l.includes(bin) && !/^\s*\d+\s+Z/.test(l))
}
/** Playwright waits forever for a program that does not answer. */
const within = (seconds, work) =>
  Promise.race([work, new Promise((_, reject) => setTimeout(() => reject(new Error(`not done after ${seconds} s`)), seconds * 1000).unref())])
async function until(what, ok, seconds = 20) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) if (await ok()) return
  throw new Error(`never: ${what}`)
}
const json = (page, path, body) =>
  page.evaluate(
    async ([path, body]) => {
      const res = await fetch(path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      return { status: res.status, ...(await res.json()) }
    },
    [path, body],
  )
const album = async (page, name) => {
  const { albums } = await json(page, '/api/albums?type=alphabeticalByName&size=50')
  return json(page, `/api/albums/${albums.find((a) => a.name === name).id}`)
}
const position = (page) => page.evaluate(() => window.__engine.audio.currentTime)
async function play(page, song) {
  await page.evaluate((s) => {
    localStorage.setItem('liner.pos', '0')
    localStorage.setItem('liner.player', JSON.stringify({ queue: [s], index: 0, volume: 0.1, repeat: 'off' }))
  }, song)
  await page.goto(new URL('/', page.url()).href)
  await page.waitForFunction(() => !!window.__engine)
  await page.waitForSelector('.acard')
  await page.waitForTimeout(500)
  await page.keyboard.press('Space')
  await until(`${song.title} plays`, async () => (await position(page)) > 0.5)
}

let app
async function step(name, run) {
  const from = Date.now()
  try {
    await within(180, run())
    console.log(`ok    ${name} (${((Date.now() - from) / 1000).toFixed(1)} s)`)
  } catch (e) {
    console.log(`FAIL  ${name}`)
    // a dialog, as when Liner cannot start, is not in this picture
    await app?.windows()[0]?.screenshot({ path: join(shots, 'fail.png') }).catch(() => {})
    throw e
  }
}

let failed = false
try {
  let page, url
  await step('starts and asks for a music folder', async () => {
    ;({ app, page } = await launch())
    await page.waitForSelector('.login-folder .btn.primary', { timeout: 60_000 })
    await page.screenshot({ path: join(shots, '1-folder.png') })
  })
  await step('reads the folder', async () => {
    await app.evaluate(({ dialog }, folder) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
    }, music)
    await page.click('.login-folder .btn.primary')
    await page.waitForSelector('.acard[data-album]', { timeout: 90_000 })
    await until('both albums', async () => (await page.locator('.acard[data-album]').count()) === 2)
    await page.screenshot({ path: join(shots, '2-library.png') })
    url = new URL(page.url()).origin
  })
  await step('keeps other programs out', async () => {
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/)
    assert.equal((await fetch(url + '/api/albums')).status, 401)
    assert.equal((await fetch(url + '/api/auth/setup')).status, 404)
  })
  await step('hides accounts and Navidrome', async () => {
    // in a narrow window it is laid out as on a phone
    const { width, height } = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
    for (const w of [500, width]) {
      await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(...size), [w, height])
      await page.waitForTimeout(500)
      assert.equal(await page.locator('.avatar, .side-foot, [href="/settings/account"]').count(), 0)
      await page.screenshot({ path: join(shots, `2-library-${w === width ? 'wide' : 'narrow'}.png`) })
    }
    for (const section of ['server', 'files', 'about']) {
      await page.evaluate((s) => (history.pushState({}, '', '/settings/' + s), dispatchEvent(new PopStateEvent('popstate'))), section)
      await page.waitForSelector('.settings-body .set-group')
      await page.waitForTimeout(800)
      assert.doesNotMatch(await page.locator('.settings').innerText(), /Navidrome|LINER_/)
      await page.screenshot({ path: join(shots, `3-${section}.png`) })
    }
  })
  await step('says its version and opens its folders', async () => {
    const [version, data] = await app.evaluate(({ app, shell }) => {
      globalThis.opened = []
      shell.openPath = async (folder) => (globalThis.opened.push(folder), '')
      return [app.getVersion(), app.getPath('userData')]
    })
    assert.ok((await page.locator('.settings').innerText()).includes(`Liner ${version}`))
    for (const button of await page.locator('.settings-body .btn').all()) await button.click()
    const opened = () => app.evaluate(() => globalThis.opened)
    await until('both were opened', async () => (await opened()).length === 2)
    assert.deepEqual(await opened(), [join(data, 'data'), join(data, 'logs')])
    for (const folder of await opened()) assert.ok(existsSync(folder), folder)
  })
  await step('shows its own picture for an album without a cover', async () => {
    // asked for by id: once the album is known to have none, it has no coverUrl
    const { id } = await album(page, 'Noise')
    const shown = await page.evaluate(async (id) => [...new Uint8Array(await (await fetch(`/api/cover/al-${id}`)).arrayBuffer())], id)
    assert.ok(Buffer.from(shown).equals(readFileSync(join(root, '../server/internal/desktop/album-placeholder.webp'))), `${shown.length} bytes`)
  })
  // enough of it that the sound moves within the file
  await step('writes tags into the song that plays, which plays on', async () => {
    const noise = await album(page, 'Noise')
    const [track] = noise.discs[0].tracks
    await play(page, track)
    const { folder } = await json(page, `/api/tags/album/${noise.id}`)
    const saved = await json(page, '/api/tags/save', { folder, changes: [{ path: `${folder}/01 Long.flac`, tags: { GENRE: ['Smoke'], COMMENT: ['x'.repeat(30_000)] } }] })
    assert.equal(saved.status, 200)
    assert.deepEqual(saved.errors, [])
    assert.ok(readFileSync(join(music, 'Noise/01 Long.flac')).subarray(0, 65536).includes('Smoke'))
    const at = await position(page)
    // by then Chrome has forgotten the file's beginning, but not its length
    await until('it goes on', async () => (await position(page)) > at + 6)
    // beyond what the player had when the file changed
    await page.evaluate(() => window.__engine.seek(200))
    await until('it goes on near the end', async () => (await position(page)) > 202)
  })
  await step('plays Apple Lossless, converted, and seeks in it', async () => {
    const [track] = (await album(page, 'Tones')).discs[0].tracks
    await play(page, track)
    assert.match(await page.evaluate(() => window.__engine.audio.currentSrc), /format=flac/)
    await page.evaluate(() => window.__engine.seek(12))
    await until('it goes on after seeking', async () => (await position(page)) > 13)
  })
  await step('ends with everything it started', async () => {
    await page.evaluate(() => localStorage.setItem('liner.theme', 'light'))
    assert.ok(processes().length >= 2)
    await app.close()
    await until('no process is left', () => processes().length === 0)
  })
  await step('comes back as it was left', async () => {
    ;({ app, page } = await launch())
    await page.waitForSelector('.acard[data-album]', { timeout: 60_000 })
    assert.equal(new URL(page.url()).origin, url)
    assert.equal(await page.evaluate(() => localStorage.getItem('liner.theme')), 'light')
    await page.screenshot({ path: join(shots, '4-again.png') })
  })
  await step('leaves nothing behind after a crash', async () => {
    // by its own id: on Windows app.process() is the shell that Playwright starts it with
    const pid = await app.evaluate(() => process.pid)
    const gone = new Promise((r) => app.process().once('exit', r))
    process.kill(pid, 'SIGKILL')
    await gone
    await until('no process is left', () => processes().length === 0)
  })
  assert.deepEqual(problems, [])
} catch (e) {
  failed = true
  console.error(e)
  const log = join(profile, 'logs/liner.log')
  if (existsSync(log)) console.error('--- liner.log\n' + readFileSync(log, 'utf8').split('\n').slice(-40).join('\n'))
} finally {
  await within(40, app?.close()).catch((e) => console.error(`closing: ${e.message}`))
  await until('the files are free', () => {
    rmSync(work, { recursive: true, force: true })
    return true
  }).catch(() => {})
}
process.exit(failed ? 1 : 0)
