import { describe, expect, it } from 'vitest'
import type { Album } from '../api/client'
import { layoutShelves, mergeLayout, moveEntry, ofFormat, sortAlbums, toItems, type ShelfEntry } from './shelf'

const album = (id: string, shelfOrder?: number, shelfFlat?: boolean) =>
  ({ id, name: id, artist: '', shelfOrder, shelfFlat }) as Album

const shape = (entries: ShelfEntry[]) =>
  entries.map((e) => (e.kind === 'album' ? e.id + (e.album.shelfFlat ? '_' : '') : `|${e.label}`)).join(' ')

describe('cabinet layout', () => {
  it('puts dividers back between the albums they stood between', () => {
    const albums = sortAlbums([album('z'), album('b', 2), album('a', 0)])
    const entries = mergeLayout(albums, [
      { id: 1, pos: 1, label: 'x', newShelf: false },
      { id: 2, pos: 3, label: 'y', newShelf: false },
      { id: 3, pos: 99, label: 'end', newShelf: false },
    ])
    expect(shape(entries)).toBe('a |x b |y |end z')
  })

  it('leaves out the albums of the other kind, but no divider', () => {
    const entries = mergeLayout([album('a', 0), { ...album('b', 2), digital: true }, album('c', 3)], [{ id: 1, pos: 1, label: 'x', newShelf: false }])
    expect(shape(ofFormat(entries, 'physical'))).toBe('a |x c')
    expect(shape(ofFormat(entries, 'digital'))).toBe('|x b')
    expect(ofFormat(entries, '')).toBe(entries)
  })

  it('saves what it loads', () => {
    const entries = mergeLayout([album('a', 0, true), album('b', 2)], [{ id: 1, pos: 1, label: 'x', newShelf: true }])
    expect(toItems(entries)).toEqual([{ album: 'a', flat: true }, { divider: { label: 'x', newShelf: true } }, { album: 'b' }])
  })

  it('piles flat cases up to a standing case’s height and starts new shelves', () => {
    const entries = mergeLayout(
      [album('a', 0), album('b', 1, true), album('c', 2, true), album('d', 3, true), album('e', 5, true)],
      [{ id: 1, pos: 4, label: '', newShelf: true }],
    )
    const shelves = layoutShelves(entries, () => 50)
    const names = shelves.map((s) =>
      s.map((b) => (b.kind === 'pile' ? `[${b.entries.map((e) => e.id).join('')}]` : b.kind === 'album' ? b.entry.id : '|')),
    )
    expect(names).toEqual([['a', '[bc]', '[d]', '|'], ['[e]']])
  })

  it('drops onto a pile lying down and onto a standing case standing up', () => {
    const entries = mergeLayout([album('a', 0), album('b', 1, true), album('c', 2)], [])
    expect(shape(moveEntry(entries, 'a', 'b'))).toBe('b_ a_ c')
    expect(shape(moveEntry(entries, 'b', 'c'))).toBe('a c b')
  })
})
