import type { Area } from 'react-easy-crop'
import type { Album, ObiDimensions } from './types'
import {
  clampCaseThicknessMm,
  clampSpineWidthMm,
  getCaseSpec,
  getSpineHeightMm,
  getSpineWidthMm,
  SPINE_HEIGHT_MM,
} from './album'
import { getObiLayout } from './obi'

export type ArtworkKind = 'cover' | 'bookletBack' | 'spine' | 'rightSpine' | 'back' | 'backInside' | 'obi' | 'disc' | 'page'
export type UnfoldedSheetMode = 'inlay' | 'jacket' | 'jacket_rev'

export interface ArtworkCrop {
  width: number
  height: number
  round: boolean
}

export interface UnfoldedSlices {
  mode: UnfoldedSheetMode
  cover?: string
  back: string
  spine: string
  rightSpine?: string
  spineWidthMm: number
  caseThicknessMm?: number
}

export interface ArtworkCropResult {
  source: string
  spineWidthMm?: number
  caseThicknessMm?: number
  obiDimensions?: ObiDimensions
  unfolded?: UnfoldedSlices
}

export function reduceRatio(width: number, height: number, round = false): ArtworkCrop {
  let a = Math.max(1, Math.round(width))
  let b = Math.max(1, Math.round(height))
  let divisor = a
  let remainder = b
  while (remainder) [divisor, remainder] = [remainder, divisor % remainder]
  return { width: a / divisor, height: b / divisor, round }
}

export function getArtworkCrop(
  kind: ArtworkKind,
  album: Pick<Album, 'caseType' | 'discs' | 'spineWidthMm' | 'caseThicknessMm' | 'obiDimensions'>,
): ArtworkCrop {
  if (kind === 'obi') {
    const obi = getObiLayout(album)
    return reduceRatio(Math.round(obi.width * 1e6), Math.round(obi.height * 1e6))
  }
  if (kind === 'spine' || kind === 'rightSpine') {
    const h = getSpineHeightMm(album)
    return reduceRatio(Math.round(getSpineWidthMm(album) * 10), Math.round(h * 10))
  }
  const spec = getCaseSpec(album)
  if (kind === 'back' || kind === 'backInside') {
    return reduceRatio(spec.backAspect[0], spec.backAspect[1])
  }
  if (kind === 'cover') {
    return reduceRatio(spec.coverAspect[0], spec.coverAspect[1])
  }
  return { width: 1, height: 1, round: kind === 'disc' }
}

export function getSpineCrop(widthMm: number, heightMm = SPINE_HEIGHT_MM): ArtworkCrop {
  return reduceRatio(Math.round(clampSpineWidthMm(widthMm) * 10), Math.round(heightMm * 10))
}

/**
 * 若上传图片本身是窄长竖条（例如已初步裁好的侧脊扫描），自动推算对应的物理宽度（mm）；
 * 若是整张展开扫描图或方形图则返回 null，避免把整张图误判为超宽侧脊。
 */
export function detectSpineWidthMm(imgWidth: number, imgHeight: number, heightMm = SPINE_HEIGHT_MM): number | null {
  if (!(imgWidth > 0) || !(imgHeight > 0)) return null
  const ratio = imgWidth / imgHeight
  if (ratio > 0.48) return null
  return clampSpineWidthMm(ratio * heightMm)
}

/** 判断图片是否为宽幅展开扫描图（例如：左脊+背面+右脊，或 背面+侧脊+正面）。 */
export function isWideUnfoldedScan(imgWidth: number, imgHeight: number): boolean {
  return imgWidth > 0 && imgHeight > 0 && imgWidth / imgHeight >= 1.18
}

/** 根据展开图模式与总宽高比，估算初始两条折痕位置（0..1）。 */
export function estimateUnfoldedFolds(mode: UnfoldedSheetMode, sheetAspect: number): [number, number] {
  const safeAspect = Number.isFinite(sheetAspect) && sheetAspect > 0.4 ? sheetAspect : mode === 'inlay' ? 151 / 118 : 288 / 125
  if (mode === 'inlay') {
    // 标准宝丽盒封底纸：总高 118 mm，背面 138 mm，剩余宽度平分给左右侧脊。
    const totalMm = safeAspect * 118
    const eachSpineMm = Math.max(3, Math.min(28, (totalMm - 138) / 2))
    const f = Math.min(0.32, Math.max(0.025, eachSpineMm / Math.max(totalMm, 20)))
    return [Math.round(f * 10000) / 10000, Math.round((1 - f) * 10000) / 10000]
  }
  // 纸盒 / 纸套外封展开：左右两翼等宽（140 mm 或 125 mm），中间为侧脊。
  const totalMm = safeAspect * 125
  const panelMm = totalMm >= 270 ? 140 : 125
  const spineMm = Math.max(2.5, Math.min(45, totalMm - panelMm * 2))
  const sideRatio = (1 - spineMm / Math.max(totalMm, 30)) / 2
  const left = Math.min(0.49, Math.max(0.25, sideRatio))
  return [Math.round(left * 10000) / 10000, Math.round((1 - left) * 10000) / 10000]
}

export function getCropOutputSize(area: Pick<Area, 'width' | 'height'>, profile: ArtworkCrop) {
  const scale = Math.min(area.width / profile.width, area.height / profile.height, 2048 / Math.max(profile.width, profile.height))
  const units = Math.floor(scale)
  if (units >= 1) return { width: profile.width * units, height: profile.height * units }
  // 微调后的比例可能需要很大的整数尺寸；允许一个像素内的取整误差，避免超出尺寸限制。
  return { width: Math.max(1, Math.round(profile.width * scale)), height: Math.max(1, Math.round(profile.height * scale)) }
}

export function getRotatedSize(width: number, height: number, rotation: number) {
  const radians = (rotation * Math.PI) / 180
  return {
    width: Math.abs(Math.cos(radians) * width) + Math.abs(Math.sin(radians) * height),
    height: Math.abs(Math.sin(radians) * width) + Math.abs(Math.cos(radians) * height),
  }
}

export function cropArtwork(
  image: HTMLImageElement,
  area: Area,
  profile: ArtworkCrop,
  rotation = 0,
  options?: { background?: string },
): string {
  const canvas = document.createElement('canvas')
  const size = getCropOutputSize(area, profile)
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable.')
  if (options?.background) {
    context.fillStyle = options.background
    context.fillRect(0, 0, size.width, size.height)
  }
  const inBounds =
    area.x >= 0 &&
    area.y >= 0 &&
    area.x + area.width <= image.naturalWidth + 0.5 &&
    area.y + area.height <= image.naturalHeight + 0.5
  if (rotation === 0 && inBounds) {
    context.drawImage(image, area.x, area.y, area.width, area.height, 0, 0, size.width, size.height)
  } else {
    const bounds = getRotatedSize(image.naturalWidth, image.naturalHeight, rotation)
    // 裁剪坐标基于旋转后的包围盒；直接绘入输出画布，支持旋转与留白适应（area 超出原图边界）。
    context.scale(size.width / area.width, size.height / area.height)
    context.translate(bounds.width / 2 - area.x, bounds.height / 2 - area.y)
    context.rotate((rotation * Math.PI) / 180)
    context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2)
  }
  return canvas.toDataURL('image/png')
}

/**
 * 将一整张展开扫描图沿两条折痕线一次性切分为各部分图片并计算真实物理厚度（mm）。
 */
export function sliceUnfoldedArtwork(
  image: HTMLImageElement,
  sheetArea: Area,
  folds: [number, number],
  mode: UnfoldedSheetMode,
  rotation = 0,
): UnfoldedSlices {
  const f1 = Math.max(0.01, Math.min(0.97, Math.min(folds[0], folds[1] - 0.01)))
  const f2 = Math.max(f1 + 0.01, Math.min(0.99, folds[1]))
  const x0 = sheetArea.x
  const x1 = sheetArea.x + sheetArea.width * f1
  const x2 = sheetArea.x + sheetArea.width * f2
  const x3 = sheetArea.x + sheetArea.width
  const h = sheetArea.height

  const sliceRect = (left: number, right: number): string => {
    const w = Math.max(1, right - left)
    const profile = reduceRatio(Math.round(w), Math.round(h))
    return cropArtwork(image, { x: left, y: sheetArea.y, width: w, height: h }, profile, rotation)
  }

  const leftImg = sliceRect(x0, x1)
  const midImg = sliceRect(x1, x2)
  const rightImg = sliceRect(x2, x3)

  if (mode === 'inlay') {
    const leftMm = ((x1 - x0) / h) * 118
    const rightMm = ((x3 - x2) / h) * 118
    const spineWidthMm = clampSpineWidthMm((leftMm + rightMm) / 2)
    return {
      mode,
      spine: leftImg,
      back: midImg,
      rightSpine: rightImg,
      spineWidthMm,
      caseThicknessMm: spineWidthMm > 10.4 ? clampCaseThicknessMm(spineWidthMm) : undefined,
    }
  }

  const spineWidthMm = clampSpineWidthMm(((x2 - x1) / h) * 125)
  const caseThicknessMm = clampCaseThicknessMm(spineWidthMm)
  return mode === 'jacket'
    ? {
        mode,
        back: leftImg,
        spine: midImg,
        cover: rightImg,
        spineWidthMm,
        caseThicknessMm,
      }
    : {
        mode,
        cover: leftImg,
        spine: midImg,
        back: rightImg,
        spineWidthMm,
        caseThicknessMm,
      }
}
