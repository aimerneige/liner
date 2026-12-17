import { describe, expect, it } from 'vitest'
import { bookletBackTurn, foldGrid, swapSpreadPairs, getBookletLayout, getSpread, getSpreadIndex, getSpreadPages } from './booklet'

describe('booklet layout', () => {
  it('keeps an even page count by adding a blank inside back cover', () => {
    expect(getBookletLayout(2)).toEqual({ physical: [0, 1], leaves: 1 })
    expect(getBookletLayout(4)).toEqual({ physical: [0, 1, 2, 3], leaves: 2 })
    expect(getBookletLayout(5)).toEqual({ physical: [0, 1, 2, 3, null, 4], leaves: 3 })
  })

  it('opens from the front cover through two-page spreads to the back cover', () => {
    const layout = getBookletLayout(5)
    expect([0, 1, 2, 3, 4].map((index) => getSpread(layout, index))).toEqual([0, 1, 1, 2, 3])
    expect(getSpreadPages(layout, 0)).toEqual({ left: undefined, right: 0 })
    expect(getSpreadPages(layout, 2)).toEqual({ left: 3, right: 4 })
    expect(getSpreadPages(layout, 3)).toEqual({ left: 5, right: undefined })
    expect([0, 1, 2, 3].map((spread) => getSpreadIndex(layout, spread))).toEqual([0, 1, 3, 4])
  })
})

describe('folded inserts', () => {
  it('splits a single scan into virtual panels', () => {
    expect(foldGrid('accordion', 1)).toEqual({ columns: 3, rows: 1 })
    expect(foldGrid('sheet', 1)).toEqual({ columns: 2, rows: 2 })
  })
  it('keeps a strip in one row and packs posters into rectangles', () => {
    expect(foldGrid('accordion', 8)).toEqual({ columns: 8, rows: 1 })
    expect(foldGrid('sheet', 8)).toEqual({ columns: 4, rows: 2 })
    expect(foldGrid('sheet', 5)).toEqual({ columns: 3, rows: 2 })
    expect(foldGrid('sheet', 2)).toEqual({ columns: 1, rows: 2 })
  })
  it('stacks an accordion that opens from the top into one column', () => {
    expect(foldGrid('accordion', 1, true)).toEqual({ columns: 1, rows: 3 })
    expect(foldGrid('accordion', 5, true)).toEqual({ columns: 1, rows: 5 })
    expect(foldGrid('sheet', 5, true)).toEqual({ columns: 3, rows: 2 })
  })
})

describe('booklet back in the lid', () => {
  it('lies upside down for a booklet that opens upward, unless turned by hand', () => {
    expect(bookletBackTurn({})).toBe(0)
    expect(bookletBackTurn({ bookletOpens: 'top' })).toBe(180)
    expect(bookletBackTurn({ bookletOpens: 'top', bookletFormat: 'accordion' })).toBe(180)
    expect(bookletBackTurn({ bookletOpens: 'top', bookletFormat: 'sheet' })).toBe(0)
    expect(bookletBackTurn({ bookletOpens: 'top', bookletBackTurn: 0 })).toBe(0)
    expect(bookletBackTurn({ bookletBackTurn: -90 })).toBe(270)
    expect(bookletBackTurn({ bookletBackTurn: 450 })).toBe(90)
  })
})

describe('booklet opening top to bottom', () => {
  it('puts the earlier page of each spread above the later one', () => {
    // cover, two lyric pages (upper, lower), back
    expect(swapSpreadPairs([0, 1, 2, 3])).toEqual([0, 2, 1, 3])
    expect(swapSpreadPairs([0, 1, 2, 3, null, 4])).toEqual([0, 2, 1, null, 3, 4])
    expect(swapSpreadPairs([0, 1, 2])).toEqual([0, 2, 1])
  })
})
