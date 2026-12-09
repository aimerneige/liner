
export async function readArtwork(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('请选择 JPG、PNG 或 WebP 格式的图片。')
  }
  if (file.size > 64 * 1024 * 1024) {
    throw new Error('请选择不超过 64 MB 的图片。')
  }
  const source = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () =>
      reject(new Error('无法读取图片，请重试。'))
    reader.onabort = () => reject(new Error('图片加载被中断。'))
    reader.readAsDataURL(file)
  })
  const image = new Image()
  image.src = source
  try {
    await image.decode()
  } catch {
    throw new Error('无法将此文件作为图片打开。')
  }
  return source
}
