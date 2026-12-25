// Importing music into a writable copy of the test library (scripts/e2e.sh
// sets LINER_MUSIC_DIR to it). Navidrome reads the original, so what arrives
// is looked up with the tag editor's folder listing.
import assert from 'node:assert/strict'
import { expect } from '@playwright/test'
import { base, confirmYes, login, start } from './lib.mjs'

const { page, open, step, shot, finish } = await start()
await login(page)

/** one second of silence with title, artist and album */
function wav(info) {
  const chunk = (id, data) => {
    const head = Buffer.alloc(8)
    head.write(id, 'latin1')
    head.writeUInt32LE(data.length, 4)
    return Buffer.concat([head, data, Buffer.alloc(data.length % 2)])
  }
  const fmt = Buffer.alloc(16)
  fmt.writeUInt16LE(1, 0)
  fmt.writeUInt16LE(1, 2)
  fmt.writeUInt32LE(8000, 4)
  fmt.writeUInt32LE(16000, 8)
  fmt.writeUInt16LE(2, 12)
  fmt.writeUInt16LE(16, 14)
  const list = Object.entries(info).map(([k, v]) => chunk(k, Buffer.from(v + '\0')))
  const body = [Buffer.from('WAVE'), chunk('fmt ', fmt), chunk('data', Buffer.alloc(16000))]
  if (list.length) body.push(chunk('LIST', Buffer.concat([Buffer.from('INFO'), ...list])))
  return chunk('RIFF', Buffer.concat(body))
}

/** a zip as old Windows programs made them: names in GBK, without saying so */
function zip(files) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
    return n >>> 0
  })
  const parts = []
  const index = []
  let at = 0
  for (const [name, data] of files) {
    const crc = ~data.reduce((c, b) => crcTable[(c ^ b) & 255] ^ (c >>> 8), ~0) >>> 0
    const common = Buffer.alloc(26)
    common.writeUInt16LE(20, 0)
    common.writeUInt32LE(0x58210000, 6) // 2024-01-01
    common.writeUInt32LE(crc, 10)
    common.writeUInt32LE(data.length, 14)
    common.writeUInt32LE(data.length, 18)
    common.writeUInt16LE(name.length, 22)
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), common, name, data)
    const where = Buffer.alloc(14)
    where.writeUInt32LE(at, 10)
    index.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), common, where, name)
    at += 30 + name.length + data.length
  }
  const central = Buffer.concat(index)
  const end = Buffer.alloc(22)
  end.write('PK\x05\x06', 'latin1')
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(central.length, 12)
  end.writeUInt32LE(at, 16)
  return Buffer.concat([...parts, central, end])
}

const dialog = page.locator('.pick-modal.import')
const rows = dialog.locator('.import-plan li')
const openDialog = () => page.locator('.page-head button[aria-label="导入音乐"]').click()
const pick = (...files) => dialog.locator('input[type=file][multiple]').setInputFiles(files)
const names = async (path) => {
  const r = await (await page.request.get(base + '/api/tags/dir?path=' + encodeURIComponent(path))).json()
  return (r.files ?? []).map((f) => f.name)
}

const songs = [
  { name: '01 海边.wav', mimeType: 'audio/wav', buffer: wav({ INAM: '海边', IART: '测试歌手', IPRD: '导入专辑' }) },
  { name: '02 山顶.wav', mimeType: 'audio/wav', buffer: wav({ INAM: '山顶', IART: '测试歌手', IPRD: '导入专辑' }) },
]

await step('looks at files and gives up', async () => {
  await openDialog()
  await expect(dialog.locator('.import-start')).toBeVisible()
  await shot('start')
  await pick(...songs, { name: 'old.rar', mimeType: '', buffer: Buffer.from('rar') }, { name: 'film.mkv', mimeType: '', buffer: Buffer.from('x') })
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('导入专辑')
  await expect(rows.first()).toContainText('测试歌手')
  await expect(rows.first()).toContainText('2 首歌曲')
  await expect(dialog).toContainText('old.rar')
  await expect(dialog).toContainText('1 个无关文件不会导入')
  await shot('plan')
  await dialog.locator('.btn.ghost').click()
  await confirmYes(page)
  await expect(dialog).toHaveCount(0)
  assert.deepEqual(await names('测试歌手/导入专辑'), [])
})

await step('imports, and skips what is there', async () => {
  await openDialog()
  await pick(songs[0])
  await dialog.locator('.btn.primary').click()
  await expect(page.locator('.toast.success')).toContainText('已导入 1 张专辑')
  await expect(dialog).toHaveCount(0)
  assert.deepEqual(await names('测试歌手/导入专辑'), ['01 海边.wav'])

  await openDialog()
  await pick(...songs)
  await expect(rows.first()).toContainText('1 个文件已经存在')
  await dialog.locator('.btn.primary').click()
  await expect(dialog).toHaveCount(0)
  assert.deepEqual(await names('测试歌手/导入专辑'), ['01 海边.wav', '02 山顶.wav'])

  await openDialog()
  await pick(...songs)
  await expect(rows.first()).toContainText('这些文件都已经在音乐文件夹里')
  await expect(dialog.locator('.btn.primary')).toBeDisabled()
  // kept as it is, it goes elsewhere, and may be imported again
  await dialog.locator('.import-tidy .set-switch').click()
  await expect(rows.first().locator('.import-folder')).toHaveText('导入专辑')
  await expect(dialog.locator('.btn.primary')).toBeEnabled()
  await shot('there')
  await page.keyboard.press('Escape')
  await confirmYes(page)
  await expect(dialog).toHaveCount(0)
})

await step('a zip with names in an old encoding', async () => {
  // 周杰伦精选集/01 晴天的记忆.wav
  const folder = [0xd6, 0xdc, 0xbd, 0xdc, 0xc2, 0xd7, 0xbe, 0xab, 0xd1, 0xa1, 0xbc, 0xaf]
  const song = [0x20, 0xc7, 0xe7, 0xcc, 0xec, 0xb5, 0xc4, 0xbc, 0xc7, 0xd2, 0xe4]
  const name = (n) => Buffer.from([...folder, 0x2f, ...Buffer.from('0' + n), ...song, ...Buffer.from('.wav')])
  await openDialog()
  await pick({ name: 'download.zip', mimeType: 'application/zip', buffer: zip([1, 2, 3].map((n) => [name(n), wav({})])) })
  await expect(rows).toHaveCount(1)
  await expect(rows.first()).toContainText('周杰伦精选集')
  await expect(rows.first()).toContainText('标签里没有专辑名')
  await dialog.locator('.import-tidy .set-switch').click()
  await dialog.locator('.btn.primary').click()
  await expect(dialog).toHaveCount(0)
  assert.deepEqual(await names('周杰伦精选集'), [1, 2, 3].map((n) => `0${n} 晴天的记忆.wav`))
})

await step('an album exported by Liner says so', async () => {
  const doc = { liner: 1, album: { name: '导出专辑', notes: 'x' }, tracks: [{ file: '01 海边.wav', title: '海边' }] }
  const files = [
    [Buffer.from('export/01 a.wav'), wav({ INAM: 'a', IART: 'b', IPRD: 'export' })],
    [Buffer.from('export/liner.json'), Buffer.from(JSON.stringify(doc))],
  ]
  await openDialog()
  await pick({ name: 'export.zip', mimeType: 'application/zip', buffer: zip(files) })
  await expect(rows.first()).toContainText('由 Liner 导出')
  await expect(dialog).not.toContainText('无关文件')
  await shot('liner')
  await page.keyboard.press('Escape')
  await confirmYes(page)
  await expect(dialog).toHaveCount(0)
})

await step('on a phone', async () => {
  const phone = await open({ width: 390, height: 844 })
  await login(phone)
  await phone.locator('button[aria-label="导入音乐"]').click()
  await phone.locator('.import input[type=file][multiple]').setInputFiles(songs)
  await expect(phone.locator('.import-plan li')).toHaveCount(1)
  await phone.waitForTimeout(400)
  await shot('phone', phone)
  await phone.close()
})

await finish()
