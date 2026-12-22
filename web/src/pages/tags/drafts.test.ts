import { beforeEach, describe, expect, it } from 'vitest'
import type { FileTags, TagFile } from '../../api/client'
import { byFolder, edited, useDrafts } from './drafts'
import { compile, segments } from './pattern'
import { survey, usual, variants } from './survey'

const file = (path: string, tags: FileTags) => ({ path, name: path.split('/').pop()!, tags, images: 0, duration: 0 }) as TagFile
const A = file('x/01 One.mp3', { TITLE: ['One'], ARTIST: ['A'], ALBUM: ['X'] })
const B = file('x/02 Two.mp3', { ARTIST: ['A'], ALBUM: ['X '] })
const C = file('y/Three.mp3', { TITLE: ['Three'], ALBUM: ['Y'] })
const s = () => useDrafts.getState()

describe('drafts', () => {
  beforeEach(() => {
    useDrafts.setState({ files: {}, edits: {}, past: [], future: [], run: null })
    s().read([A, B, C])
  })

  it('keeps only what differs from the file', () => {
    s().edit({ [A.path]: { TITLE: ['Uno'], ARTIST: ['A'] } })
    expect(s().edits).toEqual({ [A.path]: { TITLE: ['Uno'] } })
    s().edit({ [A.path]: { TITLE: ['One'] } })
    expect(s().edits).toEqual({})
  })

  it('removes a tag with an empty value', () => {
    s().edit({ [A.path]: { ARTIST: [] } })
    expect(edited(A, s().edits[A.path])).toEqual({ TITLE: ['One'], ALBUM: ['X'] })
  })

  it('takes number and title of an untitled file from its name, unless they are given', () => {
    s().edit({ [B.path]: { ALBUM: ['X'] } })
    expect(s().edits[B.path]).toEqual({ ALBUM: ['X'], TITLE: ['Two'], TRACKNUMBER: ['2'] })
    s().undo()
    s().edit({ [B.path]: { TITLE: ['Zwei'] } })
    expect(s().edits[B.path]).toEqual({ TITLE: ['Zwei'], TRACKNUMBER: ['2'] })
  })

  it('undoes typing in one field as one step', () => {
    for (const v of ['U', 'Un', 'Uno']) s().edit({ [A.path]: { TITLE: [v] } }, 'TITLE')
    s().endRun()
    s().edit({ [A.path]: { ALBUM: ['Z'] } }, 'ALBUM')
    s().undo()
    expect(s().edits).toEqual({ [A.path]: { TITLE: ['Uno'] } })
    s().undo()
    expect(s().edits).toEqual({})
    s().redo()
    s().redo()
    expect(s().edits).toEqual({ [A.path]: { TITLE: ['Uno'], ALBUM: ['Z'] } })
  })

  it('reverts one tag, one file or all of them', () => {
    s().edit({ [A.path]: { TITLE: ['1'], ALBUM: ['2'] }, [C.path]: { ALBUM: ['3'] } })
    s().revert(A.path, 'TITLE')
    expect(s().edits[A.path]).toEqual({ ALBUM: ['2'] })
    s().revert(A.path)
    expect(Object.keys(s().edits)).toEqual([C.path])
    s().revert()
    expect(s().edits).toEqual({})
  })

  it('drops edits the file has meanwhile, and keeps the others', () => {
    s().edit({ [A.path]: { TITLE: ['Uno'], ALBUM: ['Z'] } })
    s().read([{ ...A, tags: { ...A.tags, TITLE: ['Uno'] } }])
    expect(s().edits).toEqual({ [A.path]: { ALBUM: ['Z'] } })
  })

  it('writes folder by folder', () => {
    s().edit({ [A.path]: { ALBUM: ['1'] }, [C.path]: { ALBUM: ['1'] } })
    expect(byFolder(s().edits).map(([f, c]) => [f, c.length])).toEqual([['x', 1], ['y', 1]])
  })
})

describe('survey', () => {
  const tagsOf = (f: TagFile) => f.tags
  const many = [A, file('x/3', { ALBUM: ['X'], ALBUMARTIST: ['A'] }), file('x/4', { ALBUM: ['X!'] })]

  it('counts the values, the most common first', () => {
    expect(variants(many, tagsOf, 'ALBUM')).toEqual([{ value: 'X', count: 2 }, { value: 'X!', count: 1 }])
    expect(usual(many, tagsOf, 'ALBUM')).toBe('X')
    expect(usual([A, C], (f) => ({ T: [f.path] }), 'T')).toBe(A.path)
  })

  it('finds an album spelled differently and album artists missing here and there', () => {
    expect(survey(many, tagsOf)).toEqual([
      { kind: 'mixed', key: 'ALBUM', count: 2 },
      { kind: 'missing', key: 'ALBUMARTIST', paths: ['x/01 One.mp3', 'x/4'] },
    ])
  })

  it('has nothing to say about loose songs of different albums', () => {
    expect(survey(['1', '2', '3'].map((n) => file(n, { ALBUM: [n] })), tagsOf)).toEqual([])
  })
})

describe('segments', () => {
  it('cuts a name where the pattern does', () => {
    const c = compile('%track% - %title%')
    if ('error' in c) throw new Error()
    expect(segments('02 - Song', c)?.map((x) => [x.text, x.key])).toEqual([['02', 'TRACKNUMBER'], [' - ', undefined], ['Song', 'TITLE']])
    expect(segments('Song', c)).toBeNull()
  })
})
