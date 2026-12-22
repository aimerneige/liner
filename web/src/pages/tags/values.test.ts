import { describe, expect, it } from 'vitest'
import type { TagFile } from '../../api/client'
import { entries, updatesFrom } from './entries'
import { fmtSize, parse, same, setTag, show, stem } from './fields'

describe('tag cells', () => {
  it('show several values in one text and read them back', () => {
    expect(show(['A', 'B'])).toBe('A; B')
    expect(parse(' A ;B;; ')).toEqual(['A', 'B'])
    expect([parse(''), show(undefined)]).toEqual([[], ''])
    expect([same(undefined, []), same(['A', 'B'], ['A; B']), same(['A'], ['B'])]).toEqual([true, true, false])
  })

  it('change a copy of the tags', () => {
    const tags = { TITLE: ['a'], GENRE: ['x'] }
    expect(setTag(tags, 'TITLE', ['b'])).toEqual({ TITLE: ['b'], GENRE: ['x'] })
    expect(setTag(tags, 'GENRE', [])).toEqual({ TITLE: ['a'] })
    expect(tags).toEqual({ TITLE: ['a'], GENRE: ['x'] })
  })

  it('name files', () => {
    expect([stem('01. A.flac'), stem('none')]).toEqual(['01. A', 'none'])
    expect([fmtSize(2048), fmtSize(5.5 * 1024 * 1024)]).toEqual(['2 KB', '5.5 MB'])
  })
})

it('writes decoded texts back into the values they came from', () => {
  const tags: Record<string, Record<string, string[]>> = { '1.mp3': { TITLE: ['t'], ARTIST: ['ok', 'bad'] }, '2.mp3': { TITLE: ['fine'] } }
  const es = entries(Object.keys(tags).map((path) => ({ path }) as TagFile), (f) => tags[f.path])
  expect(es.map((e) => e.text)).toEqual(['t', 'ok', 'bad', 'fine'])
  // only the tags chosen, and only files where something changed
  const up = updatesFrom(es, ['T', 'ok', 'good', 'fine'], new Set(['ARTIST']), (path) => tags[path])
  expect(up).toEqual({ '1.mp3': { ARTIST: ['ok', 'good'] } })
  expect(tags['1.mp3'].ARTIST).toEqual(['ok', 'bad'])
})
