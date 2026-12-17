// 骑马钉小册子的物理排版：页数必为偶数，封面在右、封底在左。
// 内容页 = [封面, ...内页, 封底]；页数为奇数时，在封底前补一张空白的封三。

export interface BookletLayout {
  /** 物理页 → 内容页序号；null 表示补上的空白页。 */
  physical: (number | null)[]
  /** 纸张（leaf）数量，每张纸正反两面各一页。 */
  leaves: number
}

export function getBookletLayout(count: number): BookletLayout {
  const content = Array.from({ length: Math.max(count, 0) }, (_, index) => index)
  const physical: (number | null)[] = content.length % 2
    ? [...content.slice(0, -1), null, content[content.length - 1]]
    : content
  return { physical, leaves: physical.length / 2 }
}

export function getPhysicalPage(layout: BookletLayout, index: number): number {
  return Math.max(0, layout.physical.indexOf(index))
}

/** 0 = 合上看封面；leaves = 翻完合上看封底；其余为打开的跨页。 */
export function getSpread(layout: BookletLayout, index: number): number {
  return Math.floor((getPhysicalPage(layout, index) + 1) / 2)
}

/** 跨页左右两侧的物理页；合上时只有一侧。 */
export function getSpreadPages(layout: BookletLayout, spread: number): { left?: number; right?: number } {
  const left = spread * 2 - 1
  const right = spread * 2
  return {
    left: left >= 0 ? left : undefined,
    right: right < layout.physical.length ? right : undefined,
  }
}

/** 翻到某个跨页后作为“当前页”的内容页：优先左页，其次右页。 */
export function getSpreadIndex(layout: BookletLayout, spread: number): number {
  const { left, right } = getSpreadPages(layout, spread)
  for (const page of [left, right]) {
    const index = page === undefined ? null : layout.physical[page]
    if (index !== null && index !== undefined) return index
  }
  return 0
}

/**
 * A booklet that opens top to bottom is creased along the bottom of its cover:
 * the cover swings down, so in each open spread the leaf just turned lies below
 * (physical page 2s-1) and the next page above (2s). Read top to bottom, the
 * upper page comes first: swap each pair of physical pages after the cover so
 * that pages in reading order land that way round.
 */
export function swapSpreadPairs<T>(physical: T[]): T[] {
  const n = physical.length
  return physical.map((_, i) => physical[i === 0 ? 0 : i % 2 ? (i + 1 < n ? i + 1 : i) : i - 1])
}

/**
 * A single scan spans all folds. Otherwise each upload occupies one panel.
 * An accordion that opens from the top unfolds downward, one panel per row.
 */
export function foldGrid(format: 'accordion' | 'sheet', count: number, top = false) {
  if (format === 'accordion') {
    const n = count === 1 ? 3 : count
    return top ? { columns: 1, rows: n } : { columns: n, rows: 1 }
  }
  if (count === 1) return { columns: 2, rows: 2 }
  if (count === 2) return { columns: 1, rows: 2 }
  // Prefer a complete rectangle when a moderately wider sheet fits.
  const columns = Math.ceil(Math.sqrt(count))
  for (let r = Math.floor(Math.sqrt(count)); r >= 2; r--) {
    if (count / r > 2.5 * r) break
    if (count % r === 0) return { columns: count / r, rows: r }
  }
  return { columns, rows: Math.ceil(count / columns) }
}

/**
 * How far (degrees, clockwise) the booklet's back is turned where it shows
 * inside the lid. Unfolded, a booklet that opens top to bottom has its front
 * above its back, both upright; folded and lying upright in the case, its back
 * seen inside the lid is upside down. A turn set by hand takes precedence.
 */
export function bookletBackTurn(p: { bookletFormat?: string; bookletOpens?: string; bookletBackTurn?: number }): number {
  const auto = p.bookletOpens === 'top' && p.bookletFormat !== 'sheet' ? 180 : 0
  const turn = Math.round((p.bookletBackTurn ?? auto) / 90) * 90
  return ((turn % 360) + 360) % 360
}
