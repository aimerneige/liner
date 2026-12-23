export * from '../lumina/core/color'
export type { Palette } from '../lumina/core/types'

/** the colour behind an artist without a picture: always the same for a name (.cover.named) */
export function nameHue(name: string) {
  let h = 0
  for (const c of name) h = (h * 31 + c.codePointAt(0)!) % 360
  return { '--hue': h } as React.CSSProperties
}
