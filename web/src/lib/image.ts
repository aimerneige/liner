const MAX_EDGE = 2400

/**
 * Downscale large images in the browser before upload so stored artwork stays
 * reasonably small. Small images (and GIFs) are uploaded untouched.
 */
export async function prepareImage(file: File): Promise<Blob> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file)
  } catch {
    return file
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height))
  if (scale === 1 && file.size < 6 << 20) {
    bmp.close()
    return file
  }
  const w = Math.round(bmp.width * scale)
  const h = Math.round(bmp.height * scale)
  const canvas = new OffscreenCanvas(w, h)
  const ctx = canvas.getContext('2d')!
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg'
  return canvas.convertToBlob({ type, quality: 0.92 })
}
