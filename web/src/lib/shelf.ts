import type { Album, ShelfDivider, ShelfItem } from '../api/client'

/** One place in the cabinet: an album (standing, or flat when album.shelfFlat) or a divider. */
export type ShelfEntry =
  | { kind: 'album'; id: string; album: Album }
  | { kind: 'divider'; id: string; label: string; newShelf: boolean }

/** What one shelf holds, left to right: standing cases, piles of flat ones and dividers. */
export type ShelfBlock =
  | { kind: 'album'; entry: Extract<ShelfEntry, { kind: 'album' }> }
  | { kind: 'pile'; entries: Extract<ShelfEntry, { kind: 'album' }>[] }
  | { kind: 'divider'; entry: Extract<ShelfEntry, { kind: 'divider' }> }

/** A pile is no taller than a case standing up (125 mm). */
export const PILE_MAX_MM = 125

let dividerSeq = 0
/** Client-side id of a divider; never a Navidrome album id. */
export const dividerId = () => `§divider-${++dividerSeq}`

export function albumEntry(album: Album): ShelfEntry {
  return { kind: 'album', id: album.id, album }
}

export function dividerEntry(label = '', newShelf = false): ShelfEntry {
  return { kind: 'divider', id: dividerId(), label, newShelf }
}

/** Arranged albums first, in their order; the rest by the order given (by name). */
export function sortAlbums(all: Album[]): Album[] {
  return all
    .map((a, i) => ({ a, k: a.shelfOrder ?? Number.MAX_SAFE_INTEGER, i }))
    .sort((x, y) => x.k - y.k || x.i - y.i)
    .map((x) => x.a)
}

/**
 * Puts the dividers between albums sorted by sortAlbums: a divider stands
 * before the first album placed after it; trailing dividers go at the end.
 */
export function mergeLayout(albums: Album[], dividers: ShelfDivider[]): ShelfEntry[] {
  const ds = [...dividers].sort((a, b) => a.pos - b.pos || a.id - b.id)
  const out: ShelfEntry[] = []
  let d = 0
  for (const a of albums) {
    const k = a.shelfOrder ?? Number.MAX_SAFE_INTEGER
    while (d < ds.length && ds[d].pos < k) {
      out.push(dividerEntry(ds[d].label, ds[d].newShelf))
      d++
    }
    out.push(albumEntry(a))
  }
  for (; d < ds.length; d++) out.push(dividerEntry(ds[d].label, ds[d].newShelf))
  return out
}

/** '' = all, or only the albums with or without a physical edition */
export type ShelfFormat = '' | 'physical' | 'digital'

/** The albums of one kind; the dividers stay between them. */
export const ofFormat = (entries: ShelfEntry[], format: ShelfFormat): ShelfEntry[] =>
  format ? entries.filter((e) => e.kind === 'divider' || !!e.album.digital === (format === 'digital')) : entries

export function toItems(entries: ShelfEntry[]): ShelfItem[] {
  return entries.map((e) =>
    e.kind === 'album'
      ? e.album.shelfFlat
        ? { album: e.id, flat: true }
        : { album: e.id }
      : { divider: { label: e.label, newShelf: e.newShelf } },
  )
}

/**
 * Splits the cabinet into shelves (a divider set to start a new shelf ends
 * its own) and gathers neighbouring flat cases into piles of at most
 * PILE_MAX_MM.
 */
export function layoutShelves(entries: ShelfEntry[], thicknessMm: (a: Album) => number): ShelfBlock[][] {
  const shelves: ShelfBlock[][] = [[]]
  let pile: Extract<ShelfBlock, { kind: 'pile' }> | null = null
  let height = 0
  for (const e of entries) {
    const shelf = shelves[shelves.length - 1]
    if (e.kind === 'divider') {
      pile = null
      shelf.push({ kind: 'divider', entry: e })
      if (e.newShelf) shelves.push([])
      continue
    }
    if (!e.album.shelfFlat) {
      pile = null
      shelf.push({ kind: 'album', entry: e })
      continue
    }
    const mm = thicknessMm(e.album)
    if (!pile || height + mm > PILE_MAX_MM) {
      pile = { kind: 'pile', entries: [] }
      height = 0
      shelf.push(pile)
    }
    pile.entries.push(e)
    height += mm
  }
  if (shelves.length > 1 && !shelves[shelves.length - 1].length) shelves.pop()
  return shelves
}

export interface ShelfSelection {
  ids: Set<string>
  anchor?: string
}

/** Shift extends the selection in cabinet order, skipping dividers. */
export function selectAlbum(albums: Album[], selection: ShelfSelection | undefined, id: string, shift: boolean): ShelfSelection {
  const ids = new Set(selection?.ids)
  if (shift && selection?.anchor && selection.anchor !== id) {
    const from = albums.findIndex((a) => a.id === selection.anchor)
    const to = albums.findIndex((a) => a.id === id)
    if (from < 0 || to < 0) return selection
    for (let i = Math.min(from, to); i <= Math.max(from, to); i++) ids.add(albums[i].id)
    return { ids, anchor: selection.anchor }
  }
  if (ids.has(id)) ids.delete(id)
  else ids.add(id)
  return { ids, anchor: ids.has(id) ? id : undefined }
}

/** Dragging a selected album moves the whole selection in shelf order.
 * The grabbed spine determines the side of the target, just like the drop marker. */
export function moveEntry(entries: ShelfEntry[], id: string, overId: string, selected?: ReadonlySet<string>): ShelfEntry[] {
  const from = entries.findIndex((e) => e.id === id)
  const to = entries.findIndex((e) => e.id === overId)
  if (from < 0 || to < 0 || from === to) return entries
  const group = entries[from].kind === 'album' && selected?.has(id) ? selected : undefined
  const moving = (e: ShelfEntry) => group ? e.kind === 'album' && group.has(e.id) : e.id === id
  const over = entries[to]
  if (moving(over)) return entries
  const moved = entries.filter(moving).map((e) => {
    if (e.kind !== 'album' || over.kind !== 'album' || !!e.album.shelfFlat === !!over.album.shelfFlat) return e
    return albumEntry({ ...e.album, shelfFlat: !!over.album.shelfFlat })
  })
  const rest = entries.filter((e) => !moving(e))
  const at = rest.indexOf(over) + (from < to ? 1 : 0)
  return [...rest.slice(0, at), ...moved, ...rest.slice(at)]
}
