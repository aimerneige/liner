
import { t } from '../i18n'

/** Refuses what is no picture, or too large a one. */
export function checkArtwork(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error(t('packaging.cropper.readErrors.unsupportedType'))
  }
  if (file.size > 64 * 1024 * 1024) {
    throw new Error(t('packaging.cropper.readErrors.tooLarge'))
  }
}

export async function readArtwork(file: File): Promise<string> {
  checkArtwork(file)
  const source = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(new Error(t('packaging.cropper.readErrors.readFailed')))
    reader.onabort = () => reject(new Error(t('packaging.cropper.readErrors.aborted')))
    reader.readAsDataURL(file)
  })
  const image = new Image()
  image.src = source
  try {
    await image.decode()
  } catch {
    throw new Error(t('packaging.cropper.readErrors.decodeFailed'))
  }
  return source
}
