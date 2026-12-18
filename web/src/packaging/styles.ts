// The print styles missing sheets can be designed in.
import type { CoverScreen } from './coverScreen'
import { generateCover, getBackCoverArtwork, getDiscArtwork, getInnerArtwork, getObiArtwork } from './generatedCover'
import { glowPrints } from './glow'
import { halftonePrints } from './halftone'
import { getPackagingStyle } from './motifs'
import type { PrintStyle, StylePrints } from './prints'
import { ringPrints } from './rings'
import { tapePrints } from './tape'
import type { ArtworkStyle } from './types'
import { washiPrints } from './washi'

const geometricPrints: PrintStyle = (album) => ({
  front: () => {
    const { id, accent } = getPackagingStyle(album)
    return generateCover(album, { id, color: album.color, ink: album.ink, accent })
  },
  back: () => getBackCoverArtwork({ ...album, tracks: album.tracks ?? [] }),
  inner: (side) => getInnerArtwork(album, side),
  disc: (disc) => getDiscArtwork(album, disc),
  obi: () => getObiArtwork(album),
  spine: { color: album.color, ink: album.ink },
})

const STYLES: Record<ArtworkStyle, PrintStyle> = {
  geometric: geometricPrints, halftone: halftonePrints, tape: tapePrints, rings: ringPrints, washi: washiPrints, glow: glowPrints,
}

/** styles that print from the cover, and so have to sample it first */
export const needsCover = (style?: ArtworkStyle) => style === 'halftone' || style === 'glow'

export const stylePrints = (album: Parameters<PrintStyle>[0] & { artworkStyle?: ArtworkStyle }, screen?: CoverScreen | null): StylePrints =>
  (STYLES[album.artworkStyle ?? 'geometric'] ?? geometricPrints)(album, screen)
