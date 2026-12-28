import type { AlbumListType, SortOrder } from '../api/client'

const SORT = 'liner.sort'
const ORDER = 'liner.sortOrder'

export const ALBUM_SORTS: AlbumListType[] = ['newest', 'alphabeticalByName', 'alphabeticalByArtist', 'byYear', 'byReleaseDate', 'byPurchase', 'recent', 'frequent', 'starred', 'random']

/** Names start at the beginning, dates and numbers of plays at the top. */
export const defaultOrder = (type: AlbumListType): SortOrder =>
  type === 'alphabeticalByName' || type === 'alphabeticalByArtist' ? 'asc' : 'desc'

/** every sort remembers its own direction */
function savedOrders(): Partial<Record<AlbumListType, SortOrder>> {
  try {
    const v = JSON.parse(localStorage.getItem(ORDER) ?? '{}')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

export function savedSort(): AlbumListType {
  const v = localStorage.getItem(SORT) as AlbumListType
  return ALBUM_SORTS.includes(v) ? v : 'newest'
}

export function savedOrder(type: AlbumListType): SortOrder {
  const v = savedOrders()[type]
  return v === 'asc' || v === 'desc' ? v : defaultOrder(type)
}

const OWNED = 'liner.ownedOnly'
export const savedOwned = () => localStorage.getItem(OWNED) === 'true'
export const saveOwned = (on: boolean) => localStorage.setItem(OWNED, String(on))

export function saveSort(type: AlbumListType, order: SortOrder) {
  localStorage.setItem(SORT, type)
  localStorage.setItem(ORDER, JSON.stringify({ ...savedOrders(), [type]: order }))
}
