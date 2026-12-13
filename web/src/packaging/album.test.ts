import { describe, expect, it } from 'vitest'
import {
  clampCaseThicknessMm,
  clampSpineWidthMm,
  getCaseSpec,
  getCaseThicknessMm,
  getSpineHeightMm,
  getSpineWidthMm,
} from './album'

describe('real-world album case types & variable thickness', () => {
  it('provides accurate physical defaults across all 5 case types', () => {
    expect(getCaseThicknessMm({})).toBe(10.4)
    expect(getSpineWidthMm({})).toBe(6.5)
    expect(getSpineHeightMm({})).toBe(118)

    expect(getCaseThicknessMm({ caseType: 'slim' })).toBe(5.2)
    expect(getSpineWidthMm({ caseType: 'slim' })).toBe(4.2)

    expect(getCaseThicknessMm({ caseType: 'fatbox' })).toBe(24.0)
    expect(getSpineWidthMm({ caseType: 'fatbox' })).toBe(21.0)

    expect(getCaseThicknessMm({ caseType: 'digipak' })).toBe(8.0)
    expect(getSpineWidthMm({ caseType: 'digipak' })).toBe(8.0)
    expect(getSpineHeightMm({ caseType: 'digipak' })).toBe(125)
    expect(getCaseSpec({ caseType: 'digipak' }).widthMm).toBe(140)

    expect(getCaseThicknessMm({ caseType: 'sleeve' })).toBe(4.0)
    expect(getSpineWidthMm({ caseType: 'sleeve' })).toBe(4.0)
    expect(getCaseSpec({ caseType: 'sleeve' }).widthMm).toBe(125)
  })

  it('auto-expands plastic case thickness when an uploaded spine exceeds standard thickness', () => {
    expect(getCaseThicknessMm({ caseType: 'jewel', spineWidthMm: 18.5 })).toBe(18.5)
    // Narrower spine paper (6.5 mm) keeps standard 10.4 mm outer plastic shell
    expect(getCaseThicknessMm({ caseType: 'jewel', spineWidthMm: 6.5 })).toBe(10.4)
    // Cardboard cases link spine width and outer thickness 1:1
    expect(getCaseThicknessMm({ caseType: 'digipak', spineWidthMm: 12.6 })).toBe(12.6)
    expect(getSpineWidthMm({ caseType: 'sleeve', caseThicknessMm: 3.4 })).toBe(3.4)
  })

  it('clamps thickness and spine width between 2 mm and 60 mm', () => {
    expect(clampCaseThicknessMm(0.5)).toBe(2)
    expect(clampCaseThicknessMm(80)).toBe(60)
    expect(clampSpineWidthMm(55.44)).toBe(55.4)
  })
})
