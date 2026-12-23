// Puts .br and .gz copies next to the scripts and styles in dist/, which the
// server sends to browsers that take them. Not part of `npm run build`: the
// desktop client talks to itself and would only grow by them.
import { readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, constants, gzip } from 'node:zlib'

const dir = new URL('../dist/assets/', import.meta.url).pathname
const br = promisify(brotliCompress)
const gz = promisify(gzip)

const files = (await readdir(dir)).filter((f) => /\.(js|css|svg|json)$/.test(f))
let before = 0
let after = 0
const work = files.values()
await Promise.all(
  Array.from({ length: 4 }, async () => {
    for (const name of work) {
      const file = join(dir, name)
      const { size } = await stat(file)
      if (size < 1024) continue // fits in one packet anyway
      const data = await readFile(file)
      const small = await br(data, { params: { [constants.BROTLI_PARAM_SIZE_HINT]: size } })
      await Promise.all([writeFile(file + '.br', small), writeFile(file + '.gz', await gz(data, { level: 9 }))])
      before += size
      after += small.length
    }
  }),
)
const mb = (n) => (n / 1e6).toFixed(1) + ' MB'
console.log(`compressed ${mb(before)} of scripts and styles to ${mb(after)} (br)`)
