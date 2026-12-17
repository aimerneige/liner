// Cutting pictures out of a scan, on a canvas.
export interface Area {
  x: number
  y: number
  width: number
  height: number
}

export interface ArtworkCrop {
  width: number
  height: number
}

/** longest side of a stored picture, in pixels */
export const MAX_ARTWORK_PX = 2048

export function reduceRatio(width: number, height: number): ArtworkCrop {
  let a = Math.max(1, Math.round(width))
  let b = Math.max(1, Math.round(height))
  let divisor = a
  let remainder = b
  while (remainder) [divisor, remainder] = [remainder, divisor % remainder]
  return { width: a / divisor, height: b / divisor }
}

export function getCropOutputSize(area: Pick<Area, 'width' | 'height'>, profile: ArtworkCrop, maxPx = MAX_ARTWORK_PX) {
  const scale = Math.min(area.width / profile.width, area.height / profile.height, maxPx / Math.max(profile.width, profile.height))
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

/** Cut `area` (pixels of the rotated picture's bounding box) out of the picture. */
export function cropArtwork(image: HTMLImageElement, area: Area, profile: ArtworkCrop, rotation = 0, maxPx = MAX_ARTWORK_PX): string {
  const canvas = document.createElement('canvas')
  const size = getCropOutputSize(area, profile, maxPx)
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable.')
  context.imageSmoothingQuality = 'high'
  if (rotation === 0) {
    context.drawImage(image, area.x, area.y, area.width, area.height, 0, 0, size.width, size.height)
  } else {
    const bounds = getRotatedSize(image.naturalWidth, image.naturalHeight, rotation)
    // 裁剪坐标基于旋转后的包围盒；直接绘入输出画布。
    context.scale(size.width / area.width, size.height / area.height)
    context.translate(bounds.width / 2 - area.x, bounds.height / 2 - area.y)
    context.rotate((rotation * Math.PI) / 180)
    context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2)
  }
  return canvas.toDataURL('image/png')
}

/** The picture turned a quarter clockwise (90) or anticlockwise (-90), as a PNG data URL. */
export async function turnPicture(source: string, by: 90 | -90): Promise<string> {
  const image = new Image()
  image.src = source
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalHeight
  canvas.height = image.naturalWidth
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable.')
  context.translate(canvas.width / 2, canvas.height / 2)
  context.rotate((by * Math.PI) / 180)
  context.drawImage(image, -image.naturalWidth / 2, -image.naturalHeight / 2)
  return canvas.toDataURL('image/png')
}
