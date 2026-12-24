// Collects the programs that go into the client under vendor/<os>-<arch>:
// Liner's server, built from ../server, and Navidrome and ffmpeg, downloaded
// as vendor.json says. Downloads are kept in vendor/cache.
//
// Neither is released for Windows on ARM. There win-arm64 takes the x64 ones,
// which Windows 11 runs itself; the server and Electron are native.
//
//   node scripts/vendor.mjs [os-arch ...]     e.g. win-x64; default: this computer
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { unzipSync } from 'fflate'

const root = fileURLToPath(new URL('..', import.meta.url))
const server = join(root, '../server')
const cache = join(root, 'vendor/cache')
const manifest = JSON.parse(readFileSync(join(root, 'vendor.json'), 'utf8'))

const OS = { win32: 'win', darwin: 'mac', linux: 'linux' }
const GOOS = { win: 'windows', mac: 'darwin', linux: 'linux' }
const GOARCH = { x64: 'amd64', arm64: 'arm64' }

async function download(part, target) {
  const entry = part.files[target]
  if (!entry) throw new Error(`no build for ${target}`)
  const [name, sha256] = entry
  const file = join(cache, name)
  const intact = (data) => createHash('sha256').update(data).digest('hex') === sha256
  if (existsSync(file)) {
    const data = readFileSync(file)
    if (intact(data)) return data
  }
  console.log(`downloading ${name}`)
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(part.url + name)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = Buffer.from(await res.arrayBuffer())
      if (!intact(data)) throw new Error('wrong checksum')
      writeFileSync(file + '.part', data)
      renameSync(file + '.part', file)
      return data
    } catch (e) {
      if (attempt === 3) throw new Error(`${name}: ${e.message}`)
      await new Promise((r) => setTimeout(r, 2000 * attempt))
    }
  }
}

/** The named files of a .zip or .tar.gz. */
function extract(archive, name, wanted) {
  if (name.endsWith('.zip')) {
    const files = unzipSync(archive, { filter: (f) => wanted.includes(f.name) })
    return wanted.map((w) => files[w])
  }
  // plain tar: 512-byte headers, each followed by the file padded to 512
  const tar = gunzipSync(archive)
  const found = {}
  for (let at = 0; at + 512 <= tar.length && tar[at]; ) {
    const text = (from, length) => tar.toString('utf8', at + from, at + from + length).split('\0')[0]
    const size = parseInt(text(124, 12), 8)
    found[text(0, 100).replace(/^\.\//, '')] = tar.subarray(at + 512, at + 512 + size)
    at += 512 + Math.ceil(size / 512) * 512
  }
  return wanted.map((w) => found[w])
}

async function prepare(target) {
  const [os, arch] = target.split('-')
  const exe = os === 'win' ? '.exe' : ''
  const out = join(root, 'vendor', target)
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const program = (name, data) => {
    if (!data?.length) throw new Error(`${name} is missing for ${target}`)
    writeFileSync(join(out, name + exe), data)
    chmodSync(join(out, name + exe), 0o755)
  }

  const [navidrome, ffmpeg] = await Promise.all([download(manifest.navidrome, target), download(manifest.ffmpeg, target)])
  const [bin, license] = extract(navidrome, manifest.navidrome.files[target][0], ['navidrome' + exe, 'LICENSE'])
  program('navidrome', bin)
  program('ffmpeg', gunzipSync(ffmpeg))
  // both are under the GPL 3
  if (!license?.length) throw new Error(`Navidrome's license is missing for ${target}`)
  writeFileSync(join(out, 'GPL-3.0.txt'), license)
  cpSync(join(root, 'THIRD-PARTY.md'), join(out, 'THIRD-PARTY.md'))

  execFileSync('go', ['build', '-trimpath', '-ldflags=-s -w', '-o', join(out, 'liner-desktop' + exe), './cmd/liner-desktop'], {
    cwd: server,
    stdio: 'inherit',
    env: { ...process.env, CGO_ENABLED: '0', GOOS: GOOS[os], GOARCH: GOARCH[arch] },
  })
  console.log(`vendor/${target} is ready`)
}

if (!existsSync(join(root, '../web/dist/index.html'))) {
  console.error('web/dist is missing: run "npm ci && npm run build" in web/ first')
  process.exit(1)
}
mkdirSync(cache, { recursive: true })
const targets = process.argv.slice(2)
for (const target of targets.length ? targets : [`${OS[process.platform]}-${process.arch}`]) await prepare(target)
