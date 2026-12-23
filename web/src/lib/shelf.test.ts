import { describe, expect, it } from 'vitest'
import type { Album } from '../api/client'
import {
  albumsOf, changeBox, commonName, layoutShelves, mergeLayout, moveEntry, ofFormat, packBox, selectAlbum, sortAlbums, toBoxes, toItems, type ShelfEntry,
} from './shelf'

const album = (id: string, shelfOrder?: number, shelfFlat?: boolean) =>
  ({ id, name: id, artist: '', shelfOrder, shelfFlat }) as Album

const shape = (entries: ShelfEntry[]) =>
  entries
    .map((e) => (e.kind === 'album' ? e.id + (e.album.shelfFlat ? '_' : '') : e.kind === 'box' ? `(${e.albums.map((a) => a.id).join('')})` : `|${e.label}`))
    .join(' ')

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

describe('moving a selection', () => {
  const albums = [album('a', 0), album('b', 1, true), album('c', 3), album('d', 4, true), album('e', 5)]
  const entries = mergeLayout(albums, [{ id: 1, pos: 2, label: 'x', newShelf: true }])
  const divider = entries[2].id
  const selected = new Set(['d', 'a'])

  it('selects a range backwards and toggles individual albums without changing the layout', () => {
    const first = selectAlbum(albums, undefined, 'e', false)
    const range = selectAlbum(albums, first, 'b', true)
    const result = selectAlbum(albums, range, 'd', false)
    expect([...first.ids]).toEqual(['e'])
    expect([...range.ids].sort()).toEqual(['b', 'c', 'd', 'e'])
    expect([...result.ids].sort()).toEqual(['b', 'c', 'e'])
  })

  it('moves in shelf order, matching the target orientation and the side shown by the grabbed spine', () => {
    expect(shape(moveEntry(entries, 'a', 'e', selected))).toBe('b_ |x c e a d')
    expect(shape(moveEntry(entries, 'd', 'b', selected))).toBe('a_ d_ b_ |x c e')
    expect(shape(moveEntry(entries, 'a', 'c', selected))).toBe('b_ |x c a d e')
    expect(shape(moveEntry(entries, 'd', 'c', selected))).toBe('b_ |x a d c e')
    expect(shape(entries)).toBe('a b_ |x c d_ e')
  })

  it('keeps mixed orientations at a divider and saves the shelf break only once', () => {
    expect(toItems(moveEntry(entries, 'a', divider, selected))).toEqual([
      { album: 'b', flat: true }, { divider: { label: 'x', newShelf: true } },
      { album: 'a' }, { album: 'd', flat: true }, { album: 'c' }, { album: 'e' },
    ])
    expect(shape(moveEntry(entries, divider, 'd', selected))).toBe('a b_ c d_ |x e')
  })

  it('does not save a drop on the selection or on an unknown target', () => {
    expect(moveEntry(entries, 'a', 'd', selected)).toBe(entries)
    expect(moveEntry(entries, 'a', 'unknown', selected)).toBe(entries)
  })
})

describe('box sets', () => {
  it('keeps the picture of a box, and leaves saving it to the server', () => {
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => album(id))
    const printed = { id: '§x', name: 'X', image: '/api/assets/2', original: '/api/assets/1', albums: ['c', 'd'] }
    const entries = mergeLayout([a, b, c, d], [], [{ id: '§y', name: 'Y', albums: ['a', 'b'] }, printed])
    expect(entries[1]).toMatchObject({ id: '§x', image: '/api/assets/2', original: '/api/assets/1' })
    expect(toBoxes(entries)[1]).toEqual({ id: '§x', name: 'X', cover: undefined, albums: ['c', 'd'] })
    // of two boxes put into one, the one with a picture stays
    expect(packBox(entries, new Set(['§y', '§x']))!.entries).toMatchObject([{ id: '§x', image: '/api/assets/2', albums: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }] }])
  })
  const divider = { id: 1, pos: 4, label: 'x', newShelf: false }
  const albums = [album('a', 0), album('b', 1), album('c', 2), album('d', 3), album('e', 5)]
  const box = { id: 'box', name: 'Set', cover: 'c', albums: ['c', 'gone', 'b', 'd'] }
  const entries = mergeLayout(albums, [divider], [box])

  it('stand where their first album does, with their albums in their own order', () => {
    expect(shape(entries)).toBe('a (cbd) |x e')
    expect(albumsOf(entries).map((a) => a.id).join('')).toBe('acbde')
    expect(layoutShelves(entries, () => 10)[0].map((b) => b.kind)).toEqual(['album', 'box', 'divider', 'album'])
    // none of its albums is there: nothing to show
    expect(shape(mergeLayout([album('a', 0)], [], [{ id: 'z', name: '', albums: ['gone'] }]))).toBe('a')
  })

  it('come back as they were saved', () => {
    const items = toItems(entries)
    expect(items).toEqual([{ album: 'a' }, { album: 'c' }, { album: 'b' }, { album: 'd' }, { divider: { label: 'x', newShelf: false } }, { album: 'e' }])
    expect(toBoxes(entries)).toEqual([{ ...box, albums: ['c', 'b', 'd'] }])
    const saved = albums.map((a) => ({ ...a, shelfOrder: items.findIndex((i) => 'album' in i && i.album === a.id) }))
    expect(shape(mergeLayout(sortAlbums(saved), [divider], toBoxes(entries)))).toBe(shape(entries))
  })

  it('are packed from a selection, standing up, and take in more', () => {
    const loose = mergeLayout([album('a', 0), album('b', 1, true), album('c', 3), album('d', 4)], [{ ...divider, pos: 2 }])
    const packed = packBox(loose, new Set(['d', 'b']))!
    expect(shape(packed.entries)).toBe('a (bd) |x c')
    expect(albumsOf(packed.entries).some((a) => a.shelfFlat)).toBe(false)
    const more = packBox(changeBox(packed.entries, packed.id, { name: 'Mine' }), new Set(['a', packed.id]))!
    expect(shape(more.entries)).toBe('(abd) |x c')
    expect(more.id).toBe(packed.id)
    expect(toBoxes(more.entries)[0].name).toBe('Mine')
    expect(packBox(loose, new Set(['a']))).toBeNull()
  })

  it('lose albums to the shelf beside them, and disappear with the last', () => {
    const at = entries[1] as Extract<ShelfEntry, { kind: 'box' }>
    const less = changeBox(entries, 'box', { albums: at.albums.filter((a) => a.id !== 'c') })
    expect(shape(less)).toBe('a (bd) c |x e')
    expect(toBoxes(less)[0].cover).toBeUndefined() // it was c's
    expect(shape(changeBox(entries, 'box', { albums: [] }))).toBe('a c b d |x e')
  })

  it('move as one, also in a selection, and are kept whole by the filter', () => {
    expect(shape(moveEntry(entries, 'box', 'e'))).toBe('a |x e (cbd)')
    expect(shape(moveEntry(entries, 'a', 'e', new Set(['a', 'box'])))).toBe('|x e a (cbd)')
    const mixed = mergeLayout([{ ...album('a', 0), digital: true }, album('b', 1), album('c', 2)], [], [{ id: 'm', name: '', albums: ['a', 'b'] }])
    expect(shape(ofFormat(mixed, 'digital'))).toBe('(ab)')
    expect(shape(ofFormat(mixed, 'physical'))).toBe('(ab) c')
  })

  it('are named after what their albums have in common', () => {
    const chapters = ['01', '02', '10'].map((n) => `μ's Complete BEST BOX Chapter.${n}`)
    expect(commonName(chapters)).toBe("μ's Complete BEST BOX")
    expect(commonName(["μ's BOX [Disk 01]", "μ's BOX [Disk 02]"])).toBe("μ's BOX")
    expect(commonName(['Anthology 1', 'Anthology 2'])).toBe('Anthology')
    expect(commonName(['春の歌 上', '春の歌 下'])).toBe('春の歌')
    expect(commonName(['全集（一）', '全集（二）'])).toBe('全集')
    expect(commonName(['Greatest Hits', 'Greatest Hits II'])).toBe('Greatest Hits')
    expect(commonName(['Abbey Road', 'Help!'])).toBe('')
    expect(commonName([])).toBe('')
  })
})
