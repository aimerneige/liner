const AVATAR_PX = 512

/** Shrink a square picture (data URL) to what an avatar needs. */
export async function avatarBlob(source: string): Promise<Blob> {
  const image = new Image()
  image.src = source
  await image.decode()
  const px = Math.min(AVATAR_PX, image.naturalWidth)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = px
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, px, px)
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('could not encode the picture'))), 'image/webp', 0.9),
  )
}
