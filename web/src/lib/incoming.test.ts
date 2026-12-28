import { describe, expect, it } from 'vitest'
import type { IncomingMatch } from '../api/client'
import { assign, assignedBy, replaced, tagConflicts } from './incoming'

const match: IncomingMatch = {
  files: [
    { path: 'a', length: 1, track: '1-1', tags: { ALBUM: 'Mine', TITLE: 'A', DATE: '2011' } },
    { path: 'b', length: 1, track: '1-2', tags: { ALBUM: 'Mine', TITLE: 'x', DATE: '1999' } },
    { path: 'c', length: 1, track: '', tags: { ALBUM: 'Other' } },
  ],
  tracks: { '1-1': { ALBUM: 'Real', TITLE: 'A', DATE: '2011-05-04' }, '1-2': { ALBUM: 'Real', TITLE: 'B', DATE: '2011-05-04' }, '1-3': { ALBUM: 'Real', TITLE: 'C' } },
  cue: false,
  ignored: 0,
  problems: [],
}

describe('assign', () => {
  it('moves a file, and leaves its old track without one', () => {
    const now = assignedBy(match)
    expect(now).toEqual({ '1-1': 'a', '1-2': 'b' })
    expect(assign(now, '1-3', 'a')).toEqual({ '1-2': 'b', '1-3': 'a' })
    expect(assign(now, '1-1', 'b')).toEqual({ '1-1': 'b' })
    expect(assign(now, '1-1', '')).toEqual({ '1-2': 'b' })
  })
})

describe('tagConflicts', () => {
  it('puts equal ones together and lets shorter dates be', () => {
    const list = tagConflicts(match, assignedBy(match))
    expect(list.map((c) => [c.tag, c.have, c.want, c.paths.join()])).toEqual([
      ['ALBUM', 'Mine', 'Real', 'a,b'],
      ['DATE', '1999', '2011-05-04', 'b'],
      ['TITLE', 'x', 'B', 'b'],
    ])
    expect(replaced(list, new Set([list[0].id, list[2].id]))).toEqual({ a: ['ALBUM'], b: ['ALBUM', 'TITLE'] })
  })
})
