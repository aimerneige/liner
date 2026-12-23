import { sized, type Album } from '../api/client'
import { getSpineColor, setSpineColor } from './cache'
import { extractPalette, mix } from './color'

/** The case has a colour of its own: set by hand, a palette, or read from the cover before. */
export const hasCaseColor = (album: Album) => !!(album.color || album.packaging?.artworkPalette || getSpineColor(album.id))

/** Reads the case colour and its ink from the cover, and remembers them; null without a readable cover. */
export async function sampleCaseColor(album: Album): Promise<{ color: string; ink: string } | null> {
  const c = await samplePicture(album.coverUrl)
  if (c) setSpineColor(album.id, [c.color, c.ink])
  return c
}

/** A colour that goes with a picture, and an ink for it; null when it cannot be read. */
export async function samplePicture(url: string | undefined): Promise<{ color: string; ink: string } | null> {
  if (!url) return null
  try {
    const p = await extractPalette(sized(url, 64)!)
    return { color: mix(p.dominant, '#000000', 0.12), ink: p.isDark ? mix(p.light, '#ffffff', 0.4) : '#15131a' }
  } catch {
    return null
  }
}
