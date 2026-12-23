import type { Album, ShelfBox, ShelfDivider, ShelfItem } from '../api/client'

/** One place in the cabinet: an album (standing, or flat when album.shelfFlat), a box set or a divider. */
export type ShelfEntry =
  | { kind: 'album'; id: string; album: Album }
  | { kind: 'box'; id: string; name: string; cover?: string; image?: string; original?: string; albums: Album[] }
  | { kind: 'divider'; id: string; label: string; newShelf: boolean }

export type BoxEntry = Extract<ShelfEntry, { kind: 'box' }>

/** What one shelf holds, left to right: standing cases, box sets, piles of flat cases and dividers. */
export type ShelfBlock =
  | { kind: 'box'; entry: BoxEntry }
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

/** Client-made id of a new box; never a Navidrome album id. */
export const newBoxId = () => `§box-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/** Every album in the cabinet, those in boxes too, in shelf order. */
export const albumsOf = (entries: ShelfEntry[]): Album[] =>
  entries.flatMap((e) => (e.kind === 'album' ? [e.album] : e.kind === 'box' ? e.albums : []))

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
 * A box stands where the first of its albums would.
 */
export function mergeLayout(albums: Album[], dividers: ShelfDivider[], boxes: ShelfBox[] = []): ShelfEntry[] {
  const known = new Map(albums.map((a) => [a.id, a]))
  const boxOf = new Map(boxes.flatMap((b) => b.albums.map((id) => [id, b] as const)))
  const placed = new Set<ShelfBox>()
  const ds = [...dividers].sort((a, b) => a.pos - b.pos || a.id - b.id)
  const out: ShelfEntry[] = []
  let d = 0
  for (const a of albums) {
    const k = a.shelfOrder ?? Number.MAX_SAFE_INTEGER
    while (d < ds.length && ds[d].pos < k) {
      out.push(dividerEntry(ds[d].label, ds[d].newShelf))
      d++
    }
    const box = boxOf.get(a.id)
    if (!box) out.push(albumEntry(a))
    else if (!placed.has(box)) {
      placed.add(box)
      out.push({ kind: 'box', id: box.id, name: box.name, cover: box.cover, image: box.image, original: box.original, albums: box.albums.flatMap((id) => known.get(id) ?? []) })
    }
  }
  for (; d < ds.length; d++) out.push(dividerEntry(ds[d].label, ds[d].newShelf))
  return out
}

/** '' = all, or only the albums with or without a physical edition */
export type ShelfFormat = '' | 'physical' | 'digital'

/** The albums of one kind; the dividers stay between them. A box is there, whole, if one of its albums is. */
export function ofFormat(entries: ShelfEntry[], format: ShelfFormat): ShelfEntry[] {
  if (!format) return entries
  const fits = (a: Album) => !!a.digital === (format === 'digital')
  return entries.filter((e) => e.kind === 'divider' || (e.kind === 'box' ? e.albums.some(fits) : fits(e.album)))
}

export function toItems(entries: ShelfEntry[]): ShelfItem[] {
  return entries.flatMap((e): ShelfItem[] =>
    e.kind === 'album'
      ? [e.album.shelfFlat ? { album: e.id, flat: true } : { album: e.id }]
      : e.kind === 'box'
        ? e.albums.map((a) => ({ album: a.id }))
        : [{ divider: { label: e.label, newShelf: e.newShelf } }],
  )
}

export const toBoxes = (entries: ShelfEntry[]): ShelfBox[] =>
  entries.flatMap((e) => (e.kind === 'box' ? [{ id: e.id, name: e.name, cover: e.cover, albums: e.albums.map((a) => a.id) }] : []))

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
    if (e.kind === 'box') {
      pile = null
      shelf.push({ kind: 'box', entry: e })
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

/** Shift extends the selection in cabinet order; the albums and boxes given do not include dividers. */
export function selectAlbum(albums: { id: string }[], selection: ShelfSelection | undefined, id: string, shift: boolean): ShelfSelection {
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

/** Dragging a selected album or box moves the whole selection in shelf order.
 * The grabbed spine determines the side of the target, just like the drop marker. */
export function moveEntry(entries: ShelfEntry[], id: string, overId: string, selected?: ReadonlySet<string>): ShelfEntry[] {
  const from = entries.findIndex((e) => e.id === id)
  const to = entries.findIndex((e) => e.id === overId)
  if (from < 0 || to < 0 || from === to) return entries
  const group = entries[from].kind !== 'divider' && selected?.has(id) ? selected : undefined
  const moving = (e: ShelfEntry) => group ? e.kind !== 'divider' && group.has(e.id) : e.id === id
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

/**
 * What albums that belong together are called: the words their names begin
 * with, without a volume number cut in half. '' when they have none in common.
 */
export function commonName(names: string[]): string {
  if (!names.length) return ''
  let n = 0
  while (names.every((s) => n < s.length && s[n] === names[0][n])) n++
  let name = names[0].slice(0, n)
  // the names part in the middle of a word: leave that word out
  const inWord = names.some((s) => /[\p{L}\p{N}]/u.test(s[n] ?? '')) && /[^\s]$/.test(name)
  const space = name.trimEnd().search(/\s\S*$/)
  if (inWord && space > 0) name = name.slice(0, space)
  name = name.replace(/[([{（［【「『<][^)\]}）］】」』>]*$/u, '') // "[Disk", left open
  return name.replace(/[\s\-–—~～:：・,，、/#.]+$/u, '')
}

/**
 * Puts the selected albums into one box, in shelf order, where the first of
 * them stands. A box among them takes in the others, and keeps its name; of
 * several, one with a picture of its own.
 */
export function packBox(entries: ShelfEntry[], ids: ReadonlySet<string>): { entries: ShelfEntry[]; id: string } | null {
  const chosen = entries.filter((e) => e.kind !== 'divider' && ids.has(e.id))
  if (chosen.length < 2) return null
  const albums = albumsOf(chosen).map((a) => (a.shelfFlat ? { ...a, shelfFlat: false } : a))
  const boxes = chosen.filter((e) => e.kind === 'box')
  const old = boxes.find((e) => e.image) ?? boxes[0]
  const box: BoxEntry = old ? { ...old, albums } : { kind: 'box', id: newBoxId(), name: commonName(albums.map((a) => a.name)), albums }
  return { entries: entries.flatMap((e) => (e === chosen[0] ? [box] : chosen.includes(e) ? [] : [e])), id: box.id }
}

/** Changes a box. Albums left out of it stand next to it; without any it is gone. */
export function changeBox(entries: ShelfEntry[], id: string, patch: Partial<Pick<BoxEntry, 'name' | 'cover' | 'albums'>>): ShelfEntry[] {
  return entries.flatMap((e) => {
    if (e.kind !== 'box' || e.id !== id) return [e]
    const next = { ...e, ...patch }
    const out = e.albums.filter((a) => !next.albums.includes(a))
    if (!next.albums.some((a) => a.id === next.cover)) next.cover = undefined
    return [...(next.albums.length ? [next] : []), ...out.map(albumEntry)]
  })
}
