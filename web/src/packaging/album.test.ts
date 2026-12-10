import { describe, expect, it } from 'vitest'
import {
  clampCaseThicknessMm,
  clampSpineWidthMm,
  getCaseSpec,
  getCaseThicknessMm,
  getSpineHeightMm,
  getSpineWidthMm,
} from './album'
import {
  detectSpineWidthMm,
  estimateUnfoldedFolds,
  getArtworkCrop,
  isWideUnfoldedScan,
} from './cropArtwork'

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

describe('adaptive crop profiles & unfolded scan detection', () => {
  it('adapts cover, back and spine crop ratios to the selected case type and thickness', () => {
    const jewelCover = getArtworkCrop('cover', { caseType: 'jewel' })
    expect(jewelCover).toEqual({ width: 1, height: 1, round: false })
    const jewelBack = getArtworkCrop('back', { caseType: 'jewel' })
    expect(jewelBack.width / jewelBack.height).toBeCloseTo(138 / 118, 6)

    const digipakCover = getArtworkCrop('cover', { caseType: 'digipak' })
    expect(digipakCover.width / digipakCover.height).toBeCloseTo(140 / 125, 6)
    const digipakBack = getArtworkCrop('back', { caseType: 'digipak' })
    expect(digipakBack.width / digipakBack.height).toBeCloseTo(140 / 125, 6)

    const fatboxSpine = getArtworkCrop('spine', { caseType: 'fatbox', spineWidthMm: 22 })
    expect(fatboxSpine.width / fatboxSpine.height).toBeCloseTo(22 / 118, 6)
  })

  it('auto-detects physical spine width from narrow vertical spine strips while ignoring full scans', () => {
    // 220 × 1180 px vertical strip -> 22.0 mm on 118 mm inlay height
    expect(detectSpineWidthMm(220, 1180, 118)).toBe(22)
    // 40 × 1250 px Mini-LP spine -> 4.0 mm on 125 mm jacket height
    expect(detectSpineWidthMm(40, 1250, 125)).toBe(4)
    // Square cover or wide unfolded scan returns null
    expect(detectSpineWidthMm(1200, 1200, 118)).toBeNull()
    expect(detectSpineWidthMm(1780, 1390, 118)).toBeNull()
  })

  it('recognizes wide unfolded scans and estimates sensible symmetric fold positions', () => {
    expect(isWideUnfoldedScan(1780, 1390)).toBe(true)
    expect(isWideUnfoldedScan(1000, 1000)).toBe(false)

    // Standard 151 × 118 mm inlay (6.5 + 138 + 6.5): folds near 6.5 / 151 ≈ 0.043
    const [inlayL, inlayR] = estimateUnfoldedFolds('inlay', 151 / 118)
    expect(inlayL).toBeCloseTo(6.5 / 151, 2)
    expect(inlayR).toBeCloseTo(1 - 6.5 / 151, 2)

    // Digipak 292 × 125 mm (140 + 12 + 140): folds near 140 / 292 ≈ 0.4795
    const [jL, jR] = estimateUnfoldedFolds('jacket', 292 / 125)
    expect(jL).toBeCloseTo(140 / 292, 2)
    expect(jR).toBeCloseTo(152 / 292, 2)
  })
})
