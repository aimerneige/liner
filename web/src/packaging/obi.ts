import type { Album, ObiDimensions } from './types'
import { getCaseSpec, getCaseThicknessMm, MAX_CASE_THICKNESS_MM, MIN_CASE_THICKNESS_MM, SCENE_UNITS_PER_MM } from './album'

// 日本 CD 最常见的帯（印刷厂「30-15」规格，与实物扫描一致）：正面 15 mm、背面 30 mm；
// 塑料盒高 121 mm（協和産業模板，上下留约 2 mm）、
// 纸盒/纸套（Digipak / Mini-LP）通常与 125 mm 外封等高；侧脊跟随实际专辑盒厚度。
export const OBI_HEIGHT_MM = 121
export const CARDBOARD_OBI_HEIGHT_MM = 125
export const OBI_DIMENSION_LIMITS = {
  frontWidthMm: { min: 5, max: 142, default: 15 },
  backWidthMm: { min: 5, max: 142, default: 30 },
  spineWidthMm: { min: MIN_CASE_THICKNESS_MM, max: MAX_CASE_THICKNESS_MM, default: 10.4 },
  heightMm: { min: 60, max: 125, default: OBI_HEIGHT_MM },
}
// 旧版上传的 OBI 扫描按当时的尺寸裁剪（正面 46 场景单位、高 125 mm），
// 重新裁剪前保持原几何，避免已有图片被拉伸或错位。
const LEGACY_FRONT_WIDTH_MM = 46 / SCENE_UNITS_PER_MM
const LEGACY_HEIGHT_MM = 125

export type ObiAlbum = Pick<Album, 'obiDimensions' | 'discs' | 'caseThicknessMm' | 'spineWidthMm' | 'caseType'> &
  Partial<Pick<Album, 'obiUrl'>>

function valid(value: unknown, limits: { min: number; max: number; default: number }) {
  return typeof value === 'number' && Number.isFinite(value) && value >= limits.min && value <= limits.max ? value : limits.default
}

function isLegacyUpload(album: ObiAlbum) {
  return !!album.obiUrl && album.obiDimensions?.frontWidthMm === undefined
}

export function getDefaultObiHeightMm(album: Pick<Album, 'caseType'>): number {
  return getCaseSpec(album).hasPlasticShell ? OBI_HEIGHT_MM : CARDBOARD_OBI_HEIGHT_MM
}

export function getObiDimensions(album: ObiAlbum): Required<ObiDimensions> {
  const caseThickness = getCaseThicknessMm(album)
  const defaultHeight = getDefaultObiHeightMm(album)
  return {
    frontWidthMm: isLegacyUpload(album) ? LEGACY_FRONT_WIDTH_MM : valid(album.obiDimensions?.frontWidthMm, OBI_DIMENSION_LIMITS.frontWidthMm),
    backWidthMm: valid(album.obiDimensions?.backWidthMm, OBI_DIMENSION_LIMITS.backWidthMm),
    spineWidthMm: valid(album.obiDimensions?.spineWidthMm, { ...OBI_DIMENSION_LIMITS.spineWidthMm, default: caseThickness }),
    heightMm: isLegacyUpload(album) ? LEGACY_HEIGHT_MM : valid(album.obiDimensions?.heightMm, { ...OBI_DIMENSION_LIMITS.heightMm, default: defaultHeight }),
  }
}

export function getObiLayout(album: ObiAlbum) {
  const dimensions = getObiDimensions(album)
  const pixels = (mm: number) => Math.round(mm * SCENE_UNITS_PER_MM * 1000000) / 1000000
  const frontWidth = pixels(dimensions.frontWidthMm)
  const backWidth = pixels(dimensions.backWidthMm)
  const height = pixels(dimensions.heightMm)
  const depth = dimensions.spineWidthMm * SCENE_UNITS_PER_MM
  return { frontWidth, backWidth, height, depth, width: backWidth + depth + frontWidth }
}

export type ObiLayout = ReturnType<typeof getObiLayout>
