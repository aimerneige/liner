import type { AlbumListType, SortOrder } from '../api/client'

const SORT = 'liner.sort'
const ORDER = 'liner.sortOrder'

export const ALBUM_SORTS: AlbumListType[] = ['newest', 'alphabeticalByName', 'alphabeticalByArtist', 'byReleaseDate', 'recent', 'frequent', 'starred', 'random']

/** Names start at the beginning, dates and numbers of plays at the top. */
export const defaultOrder = (type: AlbumListType): SortOrder =>
  type === 'alphabeticalByName' || type === 'alphabeticalByArtist' ? 'asc' : 'desc'

/** Sorting by release date was sorting by year before; whoever chose that keeps it, and its direction. */
function upgrade() {
  if (localStorage.getItem(SORT) === 'byYear') localStorage.setItem(SORT, 'byReleaseDate')
  const { byYear, ...rest } = savedOrders() as Record<string, SortOrder>
  if (byYear) localStorage.setItem(ORDER, JSON.stringify({ byReleaseDate: byYear, ...rest }))
}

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
  upgrade()
  const v = localStorage.getItem(SORT) as AlbumListType
  return ALBUM_SORTS.includes(v) ? v : 'newest'
}

export function savedOrder(type: AlbumListType): SortOrder {
  const v = savedOrders()[type]
  return v === 'asc' || v === 'desc' ? v : defaultOrder(type)
}

export function saveSort(type: AlbumListType, order: SortOrder) {
  localStorage.setItem(SORT, type)
  localStorage.setItem(ORDER, JSON.stringify({ ...savedOrders(), [type]: order }))
}
