import { sized, type Album } from '../api/client'
import { getSpineColor, setSpineColor } from './cache'
import { extractPalette, mix } from './color'

/** The case has a colour of its own: set by hand, a palette, or read from the cover before. */
export const hasCaseColor = (album: Album) => !!(album.color || album.packaging?.artworkPalette || getSpineColor(album.id))

/** Reads the case colour and its ink from the cover, and remembers them; null without a readable cover. */
export async function sampleCaseColor(album: Album): Promise<{ color: string; ink: string } | null> {
  if (!album.coverUrl) return null
  try {
    const p = await extractPalette(sized(album.coverUrl, 64)!)
    const pair: [string, string] = [mix(p.dominant, '#000000', 0.12), p.isDark ? mix(p.light, '#ffffff', 0.4) : '#15131a']
    setSpineColor(album.id, pair)
    return { color: pair[0], ink: pair[1] }
  } catch {
    return null
  }
}
