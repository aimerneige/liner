import { t } from '../i18n'
import type { Album } from './types'
import { clampSpineWidthMm, getSpineHeightMm, isSpineWidthMm } from './album'
import { cropArtwork, getSpineCrop, type ArtworkCropResult } from './cropArtwork'

async function loadImage(source: string) {
  const image = new Image()
  image.src = source
  try {
    await image.decode()
  } catch {
    throw new Error(t('packaging.cropper.readErrors.decodeFailed'))
  }
  return image
}

function cropToWidth(image: HTMLImageElement, widthMm: number, heightMm: number): string {
  const profile = getSpineCrop(widthMm, heightMm)
  const width = Math.min(image.naturalWidth, (image.naturalHeight * profile.width) / profile.height)
  // 两侧共用较薄宽度，自动从中心等量裁去边缘，不拉伸已有图案。
  return cropArtwork(image, { x: (image.naturalWidth - width) / 2, y: 0, width, height: image.naturalHeight }, profile)
}

export async function alignSpineArtwork(
  album: Pick<Album, 'spineUrl' | 'rightSpineUrl' | 'spineWidthMm' | 'caseType'>,
  side: 'left' | 'right',
  result: ArtworkCropResult,
): Promise<Pick<Album, 'spineUrl' | 'rightSpineUrl' | 'spineWidthMm'>> {
  if (!isSpineWidthMm(result.spineWidthMm)) throw new Error(t('packaging.cropper.errorFailed'))
  const heightMm = getSpineHeightMm(album)
  const selectedWidth = clampSpineWidthMm(result.spineWidthMm)
  const otherSource = side === 'left' ? album.rightSpineUrl : album.spineUrl
  let otherImage: HTMLImageElement | undefined
  let otherWidth = isSpineWidthMm(album.spineWidthMm) ? album.spineWidthMm : selectedWidth
  if (otherSource && !isSpineWidthMm(album.spineWidthMm)) {
    otherImage = await loadImage(otherSource)
    otherWidth = clampSpineWidthMm((otherImage.naturalWidth / otherImage.naturalHeight) * heightMm)
  }
  const width = otherSource ? Math.min(selectedWidth, otherWidth) : selectedWidth
  const source = selectedWidth > width ? cropToWidth(await loadImage(result.source), width, heightMm) : result.source
  const other = otherSource && otherWidth > width ? cropToWidth(otherImage ?? (await loadImage(otherSource)), width, heightMm) : otherSource
  return side === 'left'
    ? { spineUrl: source, rightSpineUrl: other, spineWidthMm: width }
    : { spineUrl: other, rightSpineUrl: source, spineWidthMm: width }
}
