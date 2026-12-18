// Colours and geometric motifs shared by the generated packaging.
import type { Album, ArtworkPalette, ArtworkTheme } from './types'

export const coverStyles = [
  { id: 'dusk', color: '#536f78', ink: '#f3eee0', accent: '#e4b88c' },
  { id: 'orbit', color: '#383f56', ink: '#f0eadb', accent: '#c7a778' },
  { id: 'arch', color: '#9a5546', ink: '#fff0d8', accent: '#d5b68e' },
  { id: 'waves', color: '#3e625a', ink: '#f2eedc', accent: '#9ab49a' },
  { id: 'tiles', color: '#635f4d', ink: '#f2ead7', accent: '#c38a6c' },
  { id: 'sunburst', color: '#b8673b', ink: '#fbf1df', accent: '#f1c46e' },
  { id: 'grid', color: '#e6e0d2', ink: '#2f3a3a', accent: '#cf5a3f' },
  { id: 'stripes', color: '#24343f', ink: '#f1ece0', accent: '#d9a441' },
  { id: 'bloom', color: '#a9666d', ink: '#fff3ea', accent: '#f1c7b6' },
  { id: 'horizon', color: '#4a4f6b', ink: '#f3ecdd', accent: '#d79a7a' },
  { id: 'monolith', color: '#222428', ink: '#ece6d8', accent: '#b8a37c' },
] as const

export const artworkThemes = ['dusk', 'orbit', 'arch', 'waves', 'tiles', 'sunburst', 'grid', 'stripes', 'bloom', 'horizon', 'monolith'] as const
export const artworkPalettes = [
  { id: 'cream', color: '#e8dfcc', ink: '#31352f', accent: '#a47b58' },
  { id: 'clay', color: '#9a5546', ink: '#fff0d8', accent: '#d5b68e' },
  { id: 'forest', color: '#3e625a', ink: '#f2eedc', accent: '#9ab49a' },
  { id: 'ocean', color: '#365c78', ink: '#f1efdf', accent: '#b6d0d2' },
  { id: 'midnight', color: '#463c65', ink: '#f5eede', accent: '#bea6cb' },
  { id: 'mustard', color: '#cf9f45', ink: '#2e2a22', accent: '#7d4f2a' },
  { id: 'rose', color: '#c48a8e', ink: '#fff4ee', accent: '#f4d3c4' },
  { id: 'sage', color: '#a7b399', ink: '#2f3a2c', accent: '#f3efe2' },
  { id: 'charcoal', color: '#25272b', ink: '#ece6d8', accent: '#c9a86a' },
] as const
/** 从上传封面取色的两套配色；与固定配色合计，与图形主题数量一致。 */
export const coverPaletteIds = ['coverLight', 'coverDark'] as const

/** one of the palettes made from the cover's colours, which only work with those saved */
export const isCoverPalette = (id?: string) => coverPaletteIds.some((x) => x === id)

export type CoverStyle = { id: ArtworkTheme; color: string; ink: string; accent: string }
export type ArtworkDetails = Pick<Album, 'title' | 'artist' | 'year' | 'genre' | 'color' | 'ink' | 'coverUrl' | 'discs' | 'caseType' | 'spineWidthMm' | 'caseThicknessMm' | 'obiText' | 'obiDimensions' | 'obiEnabled' | 'artworkScreen' | 'artworkPattern' | 'artworkTheme' | 'artworkPalette' | 'coverSwatches'>
export type Palette = { id: ArtworkPalette; color: string; ink: string; accent: string }

const hex = /^#[\da-f]{6}$/i
export function luminance(color: string) {
  const [red, green, blue] = [1, 3, 5].map((index) => {
    const channel = Number.parseInt(color.slice(index, index + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return red * 0.2126 + green * 0.7152 + blue * 0.0722
}
export function contrast(first: string, second: string) {
  const [light, dark] = [luminance(first), luminance(second)].sort((a, b) => b - a)
  return (light + 0.05) / (dark + 0.05)
}

/** 由封面三个主色组成配色：浅色以最亮色为底、最暗色为字，深色反之，中间色作点缀。 */
export function getCoverPalettes(swatches?: string[]): Palette[] {
  const colors = (swatches ?? []).filter((color) => hex.test(color)).slice(0, 3)
  if (!colors.length) return []
  while (colors.length < 3) colors.push(colors[colors.length - 1])
  const [lightest, middle, darkest] = [...colors].sort((a, b) => luminance(b) - luminance(a))
  const readable = (background: string, preferred: string) => contrast(background, preferred) >= 3
    ? preferred : contrast(background, '#000000') >= contrast(background, '#ffffff') ? '#000000' : '#ffffff'
  return [
    { id: 'coverLight', color: lightest, ink: readable(lightest, darkest), accent: middle },
    { id: 'coverDark', color: darkest, ink: readable(darkest, lightest), accent: middle },
  ]
}

export function getArtworkPalette(id?: ArtworkPalette, swatches?: string[]): Palette | undefined {
  return [...artworkPalettes, ...getCoverPalettes(swatches)].find((palette) => palette.id === id)
}

const prefix = 'data:image/svg+xml;charset=utf-8,'
export const opening = (style: CoverStyle) =>
  `<svg xmlns="http://www.w3.org/2000/svg" data-cd-cover="${style.id}"`

export function getGeneratedCoverStyle(url: string): CoverStyle | null {
  const style = coverStyles.find((style) => url.startsWith(prefix + encodeURIComponent(opening(style))))
  if (!style) return null
  const colors = url.match(/data-cd-colors%3D%22(%23[\da-f]{6})%2C(%23[\da-f]{6})%2C(%23[\da-f]{6})%22/i)
  return colors ? { ...style, color: decodeURIComponent(colors[1]), ink: decodeURIComponent(colors[2]), accent: decodeURIComponent(colors[3]) } : style
}

export function randomCoverStyle(previous?: CoverStyle | null): CoverStyle {
  const choices = coverStyles.filter((style) => style.id !== previous?.id)
  const style = choices[Math.floor(Math.random() * choices.length)]
  // 一半概率换用其他配色，同一图形也能有不同色调。
  if (Math.random() >= 0.5) return style
  const palette = artworkPalettes[Math.floor(Math.random() * artworkPalettes.length)]
  return { id: style.id, color: palette.color, ink: palette.ink, accent: palette.accent }
}

export function getPackagingStyle(album: ArtworkDetails): { id: CoverStyle['id']; accent: string; custom: boolean } {
  const generated = getGeneratedCoverStyle(album.coverUrl)
  const palette = getArtworkPalette(album.artworkPalette, album.coverSwatches)
  const selectedTheme = artworkThemes.find((theme) => theme === album.artworkTheme)
  if (generated) return {
    id: selectedTheme ?? generated.id,
    accent: palette?.accent ?? generated.accent,
    custom: !!selectedTheme || !!palette,
  }
  if (!/^#[\da-f]{6}$/i.test(album.color)) return { id: selectedTheme ?? 'orbit', accent: palette?.accent ?? album.ink, custom: true }
  const [red, green, blue] = [1, 3, 5].map((index) => Number.parseInt(album.color.slice(index, index + 2), 16))
  const max = Math.max(red, green, blue)
  const chroma = max - Math.min(red, green, blue)
  const sector = max === red ? green - blue : max === green ? blue - red : red - green
  const offset = max === red ? 0 : max === green ? 2 : 4
  const hue = chroma === 0 ? 0 : ((sector / chroma + offset) * 60 + 360) % 360
  // 低彩度使用克制的圆环；暖色用拱形与色块，冷色用波纹与弧线。
  let id: CoverStyle['id'] = 'orbit'
  if (chroma >= 24) {
    if (hue < 25 || hue >= 335) id = 'arch'
    else if (hue < 75) id = 'tiles'
    else if (hue < 170) id = 'waves'
    else if (hue < 255) id = 'dusk'
  }
  const accent = '#' + [red, green, blue].map((value, index) => {
    const ink = /^#[\da-f]{6}$/i.test(album.ink) ? Number.parseInt(album.ink.slice(index * 2 + 1, index * 2 + 3), 16) : 255
    return Math.round(value * 0.6 + ink * 0.4).toString(16).padStart(2, '0')
  }).join('')
  return { id: selectedTheme ?? id, accent: palette?.accent ?? accent, custom: true }
}

/** hairline version of a motif, in a 600 unit square */
export function packagingPattern(id: CoverStyle['id']): string {
  const designs: Record<CoverStyle['id'], string> = {
    dusk: '<path d="M65 320Q180 210 300 320T535 320M65 350Q180 240 300 350T535 350"/>',
    orbit: '<circle cx="300" cy="300" r="120"/><ellipse cx="300" cy="300" rx="235" ry="90"/>',
    arch: '<path d="M115 375V300A185 185 0 0 1 485 300V375M155 375V300A145 145 0 0 1 445 300V375"/>',
    waves: [255, 300, 345].map((y) => `<path d="M65 ${y}Q180 ${y - 50} 300 ${y}T535 ${y}"/>`).join(''),
    tiles: '<path d="M100 245H220V365H100ZM380 245H500V365H380Z"/><circle cx="300" cy="300" r="140"/>',
    sunburst: `<path d="M180 380A120 120 0 0 1 420 380M140 380H460"/>${[200, 220, 240, 260, 280, 300, 320, 340].map((angle) => {
      const [x, y] = [Math.cos(angle * Math.PI / 180), Math.sin(angle * Math.PI / 180)]
      return `<path d="M${300 + x * 140} ${380 + y * 140}L${300 + x * 205} ${380 + y * 205}"/>`
    }).join('')}`,
    grid: '<path d="M150 210H450M150 270H450M150 330H450M150 390H450M210 180V420M300 180V420M390 180V420"/><rect x="300" y="210" width="90" height="60"/>',
    stripes: '<path d="M100 400L260 200M180 400L340 200M260 400L420 200M340 400L500 200"/><circle cx="450" cy="220" r="28"/>',
    bloom: [0, 60, 120, 180, 240, 300].map((angle) => `<ellipse cx="300" cy="240" rx="30" ry="62" transform="rotate(${angle} 300 300)"/>`).join('') + '<circle cx="300" cy="300" r="24"/>',
    horizon: '<path d="M65 380L200 260L290 340L380 240L535 380M65 380H535"/><circle cx="430" cy="215" r="32"/>',
    monolith: '<rect x="255" y="175" width="100" height="215"/><rect x="235" y="195" width="100" height="215"/><path d="M130 260H200M130 280H200M130 300H200"/>',
  }
  return designs[id]
}

/** solid version of a motif, as on the covers: it covers about 110-490 of a 600 unit square */
export function coverDesign({ id, color, ink, accent }: CoverStyle): string {
  const designs: Record<CoverStyle['id'], string> = {
    dusk: `<circle cx="300" cy="265" r="116" fill="${accent}"/>
      <path d="M0 340Q150 245 300 350T600 315V450H0Z" fill="${color}"/>
      <path d="M0 395Q170 310 360 405T600 365" fill="none" stroke="${ink}" stroke-width="2" opacity=".5"/>`,
    orbit: `<g fill="none" stroke="${accent}">
      <circle cx="300" cy="285" r="125" stroke-width="2"/>
      <ellipse cx="300" cy="285" rx="190" ry="58" transform="rotate(-30 300 285)"/>
      <ellipse cx="300" cy="285" rx="190" ry="58" transform="rotate(30 300 285)"/>
      </g><circle cx="300" cy="285" r="38" fill="${ink}"/><circle cx="461" cy="193" r="12" fill="${accent}"/>`,
    arch: `<path d="M170 415V265A130 130 0 0 1 430 265V415Z" fill="${accent}"/>
      <path d="M210 415V270A90 90 0 0 1 390 270V415Z" fill="${color}"/>
      <circle cx="300" cy="300" r="46" fill="${ink}"/>
      <path d="M135 415H465" stroke="${ink}" stroke-width="2"/>`,
    waves: `<g fill="none" stroke="${accent}" stroke-width="14">
      ${[180, 230, 280, 330, 380].map((y) => `<path d="M60 ${y}Q180 ${y - 65} 300 ${y}T540 ${y}"/>`).join('')}
      </g><circle cx="465" cy="155" r="24" fill="${ink}"/>`,
    tiles: `<rect x="155" y="150" width="140" height="140" fill="${ink}"/>
      <circle cx="370" cy="220" r="70" fill="${accent}"/>
      <path d="M155 305H295V445Z" fill="${accent}"/>
      <path d="M305 445V375A70 70 0 0 1 445 375V445Z" fill="${ink}"/>`,
    sunburst: `<g stroke="${accent}" stroke-width="10" stroke-linecap="round">
      ${Array.from({ length: 11 }, (_, index) => {
        const angle = (190 + index * 16) * Math.PI / 180
        const [x, y] = [Math.cos(angle), Math.sin(angle)]
        return `<path d="M${300 + x * 145} ${440 + y * 145}L${300 + x * 250} ${440 + y * 250}"/>`
      }).join('')}
      </g><path d="M185 440A115 115 0 0 1 415 440Z" fill="${accent}"/>
      <path d="M95 440H505" stroke="${ink}" stroke-width="2"/>`,
    grid: `<rect x="270" y="190" width="180" height="180" fill="${accent}"/>
      <g fill="${ink}">${[130, 190, 250, 310, 370, 430].flatMap((y) => [150, 210, 270, 330, 390, 450].map((x) => `<circle cx="${x}" cy="${y}" r="5"/>`)).join('')}</g>
      <circle cx="210" cy="370" r="60" fill="none" stroke="${ink}" stroke-width="3"/>`,
    stripes: `<clipPath id="cd-stripes"><rect x="110" y="110" width="380" height="340"/></clipPath>
      <g clip-path="url(#cd-stripes)" stroke="${accent}" stroke-width="24">
      ${[-4, -3, -2, -1, 0, 1, 2, 3, 4, 5].map((index) => `<path d="M${index * 72} 450L${index * 72 + 340} 110"/>`).join('')}
      </g><circle cx="400" cy="200" r="52" fill="${ink}"/>
      <rect x="110" y="110" width="380" height="340" fill="none" stroke="${ink}" stroke-width="2"/>`,
    bloom: `<g fill="${accent}" opacity=".9">${[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => `<ellipse cx="300" cy="205" rx="40" ry="72" transform="rotate(${angle} 300 280)"/>`).join('')}</g>
      <circle cx="300" cy="280" r="40" fill="${ink}"/>
      <circle cx="300" cy="280" r="16" fill="${color}"/>`,
    horizon: `<circle cx="385" cy="215" r="58" fill="${ink}"/>
      <path d="M60 430L200 275L285 360L380 255L540 430Z" fill="${accent}"/>
      <path d="M60 430L165 350L255 410L350 340L540 430Z" fill="${ink}" opacity=".25"/>
      <path d="M60 430H540" stroke="${ink}" stroke-width="2"/>`,
    monolith: `<rect x="250" y="125" width="150" height="320" fill="${accent}"/>
      <rect x="220" y="150" width="150" height="320" fill="none" stroke="${ink}" stroke-width="2"/>
      <circle cx="455" cy="160" r="16" fill="${ink}"/>
      <path d="M120 300H190M120 318H190M120 336H190" stroke="${ink}" stroke-width="2"/>`,
  }
  return designs[id]
}

const channels = (color: string) => [1, 3, 5].map((index) => Number.parseInt(color.slice(index, index + 2), 16))

/** share of the second colour, 0-1 */
export function blend(first: string, second: string, share: number): string {
  if (!hex.test(first) || !hex.test(second)) return first
  const other = channels(second)
  return '#' + channels(first).map((value, i) => Math.round(value + (other[i] - value) * share).toString(16).padStart(2, '0')).join('')
}

/** The first of the colours that can be read on a ground; failing that, black or white. */
export function readableOn(ground: string, ...preferred: string[]): string {
  if (!hex.test(ground)) return preferred[0] ?? '#000000'
  return preferred.find((color) => hex.test(color) && contrast(ground, color) >= 4)
    ?? (contrast(ground, '#101214') >= contrast(ground, '#ffffff') ? '#101214' : '#ffffff')
}
