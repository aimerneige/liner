import { describe, expect, it } from 'vitest'
import { cutSheet, getSheet } from './sheets'
import { layDown, linesOf, standUp, WHOLE_PICTURE, type PictureCut } from './pictureCut'

const close = (a: PictureCut, b: PictureCut) => {
  for (const k of ['rotation', 'x', 'y', 'w', 'h'] as const) expect(a[k]).toBeCloseTo(b[k], 9)
}

describe('cuts of an original', () => {
  it('stand up from a scan cut on its side, and lie down again', () => {
    // the left half of the picture turned anticlockwise is its upper half
    close(standUp({ rotation: 270, x: 0, y: 0, w: 0.5, h: 1 }), { rotation: 0, x: 0, y: 0, w: 1, h: 0.5 })
    // cut a little off what is on top there: that is the right side
    close(standUp({ rotation: 270, x: 0, y: 0.1, w: 1, h: 0.9 }), { rotation: 0, x: 0, y: 0, w: 0.9, h: 1 })
    const c = { rotation: 3, x: 0.1, y: 0.2, w: 0.3, h: 0.4 }
    close(layDown(standUp(c)), c)
    close(standUp(layDown(WHOLE_PICTURE)), WHOLE_PICTURE)
  })

  it('give back the lines they were cut along', () => {
    const inlay = getSheet('inlay', { discs: [] } as never)
    const frame = { lines: [0.05, 0.1, 0.9, 0.96], top: 0.02, bottom: 0.97, rotation: 1.5 }
    const res = cutSheet({ width: 1600, height: 1200 }, frame, inlay, inlay.layouts[0], inlay.heightMm)
    expect(res.whole).toBeUndefined()
    const back = linesOf(res.cuts)!
    back.lines.forEach((x, i) => expect(x).toBeCloseTo(frame.lines[i], 9))
    expect([back.top, back.bottom, back.rotation]).toEqual([0.02, expect.closeTo(0.97, 9), 1.5])
    // the right spine was scanned anew: these no longer belong together
    expect(linesOf([res.cuts[0], res.cuts[1], WHOLE_PICTURE])).toBeNull()
  })

  it('keep panels one above the other upright', () => {
    const page = getSheet('page', { discs: [] } as never)
    const res = cutSheet({ width: 2000, height: 1000 }, { lines: [0, 0.5, 1], top: 0, bottom: 1, rotation: -90 }, page, page.stackedLayouts![0], 120, true)
    close(res.cuts[0], { rotation: 0, x: 0, y: 0, w: 1, h: 0.5 })
    close(res.cuts[1], { rotation: 0, x: 0, y: 0.5, w: 1, h: 0.5 })
    expect(linesOf(res.cuts)).toBeNull()
    expect(linesOf(res.cuts.map(layDown))!.lines).toEqual([0, 0.5, 1])
  })
})
