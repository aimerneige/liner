import { describe, expect, it } from 'vitest'
import { dropped, sortPicked, type Picked } from './importMusic'

const picked = (...paths: string[]): Picked[] => paths.map((path) => ({ path, file: new File(['x'], path.split('/').pop()!) }))

const file = (path: string) => ({ isFile: true, fullPath: path, file: (ok: (f: File) => void) => ok(new File(['x'], path.split('/').pop()!)) })
const folder = (path: string, portions: object[][]) => ({
  isFile: false,
  fullPath: path,
  createReader: () => {
    const left = [...portions, []]
    return { readEntries: (ok: (e: object[]) => void) => ok(left.shift()!) }
  },
})

describe('sortPicked', () => {
  it('takes music and what goes with it, and counts the rest', () => {
    const s = sortPicked(picked('A/01.FLAC', 'A/cover.jpg', 'A/01.zh.lrc', 'b.zip', 'c.rar', 'A/movie.mkv', 'README'))
    expect(s.take.map((f) => f.path)).toEqual(['A/01.FLAC', 'A/cover.jpg', 'A/01.zh.lrc', 'b.zip'])
    expect(s.archives).toEqual(['c.rar'])
    expect(s.ignored).toBe(2)
  })

  it("takes the liner.json of an export, but no other JSON", () => {
    const s = sortPicked(picked('A/01.flac', 'A/liner.json', 'A/package.json'))
    expect(s.take.map((f) => f.path)).toEqual(['A/01.flac', 'A/liner.json'])
    expect(s.ignored).toBe(1)
  })

  it("leaves the system's own files out without a word", () => {
    const s = sortPicked(picked('A/.DS_Store', '__MACOSX/A/._01.flac', '.trash/01.flac'))
    expect(s).toEqual({ take: [], archives: [], ignored: 0 })
  })
})

describe('dropped', () => {
  it('goes into folders, and reads them to the end', async () => {
    const entries = [folder('/A', [[file('/A/01.flac')], [folder('/A/CD2', [[file('/A/CD2/01.flac')]])]]), file('/b.mp3')]
    const data = { items: entries.map((e) => ({ kind: 'file', webkitGetAsEntry: () => e })) } as unknown as DataTransfer
    expect((await dropped(data)).map((f) => f.path)).toEqual(['A/01.flac', 'A/CD2/01.flac', 'b.mp3'])
  })
})
