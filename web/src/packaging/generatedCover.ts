// The "geometric" print style: the album's colour, a serif title and one motif
// in hairlines. Every case type shares this design; it is laid out on the real
// proportions of each sheet, and kept clear of what a paper case hides.
import type { Album, AlbumDisc } from './types'
import { discCenterOnInlayMm, getCaseSpec, getCaseType, getSpineDepth, SPINE_HEIGHT_MM, SPINE_TYPE_MM } from './album'
import { getObiLayout } from './obi'
import { DISC_FORMAT_MARK, getDiscCountLabel, getDiscFormat, LABEL_INNER_RATIO, LABEL_OUTER_RATIO } from './disc'
import { contrast, coverDesign, coverStyles, getPackagingStyle, opening, packagingPattern, readableOn, type ArtworkDetails, type CoverStyle } from './motifs'
import { block, escapeXml, fit, joinMeta, svgUrl, text as draw, textRoot, textWidth, trackList, vertical, type TextStyle } from './typeset'

export { artworkPalettes, artworkThemes, coverPaletteIds, getArtworkPalette, getCoverPalettes, getGeneratedCoverStyle, isCoverPalette, randomCoverStyle, type CoverStyle } from './motifs'
export { joinMeta } from './typeset'

const UNITS_PER_MM = 5
const sans: TextStyle = { font: 'sans-serif' }
const serif: TextStyle = { font: 'serif' }

/** One line: smaller when it is too long, and only then cut off. */
function text(value: string, x: number, y: number, size: number, maxWidth: number, style: TextStyle = sans): string {
  const set = fit(value, maxWidth, { max: size, min: size * 0.65 })
  return draw(set.lines[0] ?? '', x, y, set.size, { ...sans, ...style })
}

/** A title on the baseline y; a very long one is set as two small lines in the same place. */
function headline(value: string, x: number, y: number, size: number, maxWidth: number, style: TextStyle = {}): string {
  const one = fit(value, maxWidth, { max: size, min: size * 0.62 })
  if (!one.lines[0]?.endsWith('…')) return block(one, x, y, { ...serif, ...style })
  const two = fit(value, maxWidth, { max: size * 0.62, min: size * 0.4, lines: 2 })
  return block(two, x, y - two.size * (two.lines.length > 1 ? 0.85 : 0), { ...serif, ...style }, 1.12)
}

const credits = (album: Pick<Album, 'artist' | 'title'>) => `<title>${escapeXml(joinMeta(album.artist, album.title))}</title>`
const copyright = (album: ArtworkDetails) => ['℗ & ©', album.year || '', album.artist.trim()].filter(Boolean).join(' ')

export function generateCover(
  details: Pick<Album, 'title' | 'artist' | 'year' | 'genre'>,
  style: CoverStyle,
): string {
  const { color, ink, accent } = style
  const original = coverStyles.find((item) => item.id === style.id)
  // 图形和配色独立选择后，封面需携带实际配色，重新编辑时才能原样恢复。
  const colors = color === original?.color && ink === original.ink && accent === original.accent
    ? '' : ` data-cd-colors="${escapeXml(`${color},${ink},${accent}`)}"`
  return svgUrl(`${opening(style)}${colors} width="1000" height="1000" viewBox="0 0 600 600"${textRoot(details.title, details.artist)}>${credits(details)}
    <rect width="600" height="600" fill="${color}"/>
    <rect x="18" y="18" width="564" height="564" fill="none" stroke="${ink}" opacity=".3"/>
    ${coverDesign(style)}
    <g fill="${ink}">
      ${text(details.artist, 40, 65, 18, 520)}
      ${headline(details.title, 40, 523, 40, 520)}
      ${text(joinMeta(details.year, details.genre, 'STEREO'), 40, 560, 11, 520)}
    </g>
  </svg>`)
}

export function getDiscArtwork(album: ArtworkDetails, disc: AlbumDisc): string {
  if (disc.labelUrl) return disc.labelUrl
  const style = getPackagingStyle(album)
  const color = escapeXml(album.color)
  const ink = escapeXml(album.ink)
  // 只在实物的印刷范围内着色：内径 23 mm、外径 116 mm，其余保持透明。
  const inner = Math.round(LABEL_INNER_RATIO * 300 * 1000) / 1000
  const outer = Math.round(LABEL_OUTER_RATIO * 300 * 1000) / 1000
  // Put the real track sequence around the label, leaving the mirror band clear.
  const legend = disc.tracks.map((track, i) => String(i + 1).padStart(2, '0') + '  ' + track.title).join('   •   ')
  const chars = Array.from(legend)
  const line = chars.length > 148 ? chars.slice(0, 147).join('') + '…' : legend
  const arc = legend ? `<path id="credits" d="M 300 21 A 279 279 0 1 1 299.99 21" fill="none"/>
    <text font-family="sans-serif" font-size="10" letter-spacing="1" fill="${ink}" opacity=".87" text-anchor="middle">
      <textPath href="#credits" startOffset="50%">${escapeXml(line)}</textPath>
    </text>` : ''
  // the discs of a set that have no titles are told apart by their number
  const number = (album.discs?.length ?? 0) > 1 ? album.discs!.findIndex((item) => item.id === disc.id) + 1 : 0
  const kind = disc.title?.trim() || joinMeta(number ? `DISC ${number}` : '', DISC_FORMAT_MARK[getDiscFormat(disc)])
  const middle: TextStyle = { anchor: 'middle' }
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" data-cd-disc="${style.custom ? 'custom' : style.id}" width="1000" height="1000" viewBox="0 0 600 600"${textRoot(album.title, album.artist, legend)}>${credits(album)}
    <defs><mask id="disc-print"><circle cx="300" cy="300" r="${outer}" fill="white"/><circle cx="300" cy="300" r="${inner}" fill="black"/></mask></defs>
    <g mask="url(#disc-print)">
      <circle cx="300" cy="300" r="${outer}" fill="${color}"/>
      <g fill="none" stroke="${escapeXml(style.accent)}" stroke-width="3" opacity=".35">${packagingPattern(style.id)}</g>
      <g fill="none" stroke="${ink}" opacity=".4"><circle cx="300" cy="300" r="265"/><circle cx="300" cy="300" r="82"/></g>
      ${arc}
      <g fill="${ink}">
        ${text(album.artist, 300, 150, 17, 330, middle)}
        ${headline(album.title, 300, 195, 32, 360, middle)}
        ${text(kind, 300, 432, 13, 340, middle)}
        ${text(joinMeta(album.year, album.genre), 300, 470, 12, 250, middle)}
      </g>
    </g>
  </svg>`)
}

/** The sheet behind the case at its real size: 690 × 590 in plastic cases, the whole board of paper ones. */
function backSize(album: ArtworkDetails): [number, number] {
  const [width, height] = getCaseSpec(album).backAspect
  return [width * UNITS_PER_MM, height * UNITS_PER_MM]
}

export function getBackCoverArtwork(album: ArtworkDetails & Pick<Album, 'backCoverUrl' | 'tracks'>): string {
  if (album.backCoverUrl) return album.backCoverUrl
  const style = getPackagingStyle(album)
  const color = escapeXml(album.color)
  const ink = escapeXml(album.ink)
  const [width, height] = backSize(album)
  const measure = width - 80
  const discs = album.discs?.length ? album.discs : [{ id: '', tracks: album.tracks }]
  const { tracks } = discs[0]
  const row = (title: string, index: number) => `${String(index + 1).padStart(2, '0')}  ${title}`
  // Twelve tracks have a line each. More, whole sets, or titles too long for one line are set closer, in columns.
  const simple = discs.length === 1 && tracks.length <= 12 && tracks.every((track, i) => textWidth(row(track.title, i), 14) <= measure - 60)
  const list = simple ? `<g data-tracks="${tracks.length}">${tracks.map((track, index) => {
    const y = 190 + index * 28
    return draw(row(track.title, index), 40, y, 14, sans) + text(track.duration ?? '', width - 40, y, 12, 55, { anchor: 'end' })
  }).join('')}</g>` : trackList(discs, 40, 178, measure, height - 240, {
    max: 14, min: 6, maxColumns: discs.length > 3 ? 4 : 3, gap: discs.length > 3 ? 20 : 26, columnPerDisc: discs.length > 1 && discs.length <= 3, font: 'sans-serif', padded: true,
  }).svg
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" data-cd-back="${style.custom ? 'custom' : style.id}" data-case="${getCaseType(album)}" width="${width * 2}" height="${height * 2}" viewBox="0 0 ${width} ${height}"${textRoot(album.title, album.artist)}>${credits(album)}
    <rect width="${width}" height="${height}" fill="${color}"/>
    <rect x="18" y="18" width="${width - 36}" height="${height - 36}" fill="none" stroke="${ink}" opacity=".3"/>
    <svg x="18" y="18" width="${width - 36}" height="${height - 36}" viewBox="18 18 ${width - 36} ${height - 36}"><g fill="none" stroke="${escapeXml(style.accent)}" opacity=".15">${style.custom
      ? `<g transform="translate(${width - 270} ${height / 2 - 180}) scale(.6)" stroke-width="3">${packagingPattern(style.id)}</g>`
      : `<circle cx="${width - 70}" cy="${height / 2}" r="140"/><circle cx="${width - 70}" cy="${height / 2}" r="110"/>`}</g></svg>
    <g fill="${ink}">
      ${text(album.artist, 40, 65, 18, measure)}
      ${headline(album.title, 40, 112, 32, measure)}
      ${text('ORIGINAL RECORDINGS', 40, 150, 11, measure)}
      ${list}
      ${text(joinMeta(album.year, getDiscCountLabel(album.discs ?? []), album.genre), 40, height - 35, 11, measure)}
    </g>
  </svg>`)
}

export function getObiArtwork(album: ArtworkDetails & Pick<Album, 'obiUrl'>): string {
  if (album.obiUrl) return album.obiUrl
  const style = getPackagingStyle(album)
  const color = escapeXml(album.color)
  const ink = escapeXml(album.ink)
  const accent = escapeXml(style.accent)
  const layout = getObiLayout(album)
  const { depth, width } = layout
  const discLabel = joinMeta(album.year, getDiscCountLabel(album.discs ?? []))
  const format = DISC_FORMAT_MARK[getDiscFormat(album.discs?.[0] ?? {})].split(' · ')[0]
  const panel = (side: 'back' | 'spine' | 'front', x: number, panelWidth: number) => {
    const spine = side === 'spine'
    const fontScale = spine ? Math.min(1.15, Math.max(0.45, panelWidth / 26)) : Math.min(1, panelWidth / 46)
    const paper = style.custom ? color : side === 'back' ? '#e9e0c8' : spine ? '#e2d8bd' : '#eee6cd'
    const print = style.custom ? ink : color
    // words that would be too small to read on a narrow fold are left out
    const small = (value: string, y: number, size: number, fill = print) => {
      const set = fit(value, panelWidth - 6, { max: size, min: Math.min(size, 3.4) })
      return panelWidth > 10 && !set.lines[0]?.endsWith('…') ? draw(value, panelWidth / 2, y, set.size, { ...sans, anchor: 'middle', fill }) : ''
    }
    const column = (value: string, at: number, size: number, font: TextStyle) =>
      vertical(value, at, 150, album.artworkTheme ? 160 : 188, { max: size, min: size * 0.5, fill: print, font: font.font })
    return `<g data-obi-panel="${side}" transform="translate(${x} 0)${layout.height === 304 ? '' : ` scale(1 ${layout.height / 304})`}">
      <rect width="${panelWidth}" height="304" fill="${paper}"/>
      <rect y="24" width="${panelWidth}" height="17" fill="${print}"/>
      ${small(format, 15, 4.5)}
      ${small(side === 'front' ? album.obiText?.trim() || 'STEREO' : 'STEREO', 35, 6, style.custom ? color : ink)}
      ${small('ORIGINAL RECORDINGS', 274, 4.5)}
      ${small(discLabel, 288, 5.5)}
      ${small(album.genre, 299, 5)}
      ${column(side === 'back' ? album.artist : album.title, spine ? panelWidth / 2 : panelWidth * 16 / 46, (spine ? 12 : 15) * fontScale, serif)}
      ${spine ? '' : column(side === 'front' ? joinMeta(album.artist, album.obiText) : discLabel, panelWidth * 36 / 46, 7 * fontScale, sans)}
      ${album.artworkTheme ? `<g transform="translate(${panelWidth / 2} 250) scale(${Math.min(Math.max(4, panelWidth - 6), 36) / 600}) translate(-300 -300)" fill="none" stroke="${accent}" stroke-width="8">${packagingPattern(style.id)}</g>`
        : `<circle cx="${panelWidth / 2}" cy="250" r="${Math.min(4, Math.max(1.5, panelWidth * 0.22))}" fill="${accent}"/>`}
      <path d="M${Math.min(4, panelWidth * 0.2)} 263H${Math.max(panelWidth * 0.8, panelWidth - 4)}" stroke="${print}" opacity=".45"/>
    </g>`
  }
  // 展开图按后折页、侧脊、前折页排列，使用与 3D 纸带一致的实际尺寸。
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" data-cd-obi="${style.custom ? 'custom' : style.id}" width="${width * 3}" height="${layout.height * 3}" viewBox="0 0 ${width} ${layout.height}"${textRoot(album.title, album.artist, album.obiText ?? '')}>${credits(album)}
    ${panel('back', 0, layout.backWidth)}
    ${panel('spine', layout.backWidth, depth)}
    ${panel('front', layout.backWidth + depth, layout.frontWidth)}
    <path d="M${layout.backWidth} 0V${layout.height}M${layout.backWidth + depth} 0V${layout.height}" fill="none" stroke="${style.custom ? ink : color}" stroke-dasharray="2 3" opacity=".25"/>
  </svg>`)
}

export function getInnerArtwork(
  album: ArtworkDetails & Pick<Album, 'bookletBackUrl' | 'backInsideUrl'>,
  side: 'booklet' | 'back',
): string {
  const uploaded = side === 'booklet' ? album.bookletBackUrl : album.backInsideUrl
  if (uploaded) return uploaded
  if (side === 'back') return insideBackArtwork(album)
  const color = escapeXml(album.color)
  const ink = escapeXml(album.ink)
  const style = getPackagingStyle(album)
  const type = getCaseType(album)
  // A digipak holds a 126 × 115 mm card whose lower half stands in a pocket: its text goes to the top.
  const card = type === 'digipak'
  const [width, height] = card ? [630, 575] : type === 'sleeve' ? [625, 625] : [600, 600]
  const measure = width - 80
  const centre = height / 2 - 15
  const rule = card ? 190 : height - 140
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" data-cd-inside="booklet" data-case="${type}" width="${width === 600 ? 1000 : width * 2}" height="${height === 600 ? 1000 : height * 2}" viewBox="0 0 ${width} ${height}"${textRoot(album.title, album.artist)}>${credits(album)}
    <rect width="${width}" height="${height}" fill="${color}"/>
    <g fill="none" stroke="${escapeXml(style.custom ? style.accent : album.ink)}" opacity=".25">${style.custom
      ? `<g transform="translate(${width / 2 - 300} ${height / 2 - (card ? 250 : 300)})" stroke-width="3">${packagingPattern(style.id)}</g>`
      : `<circle cx="${width / 2}" cy="${centre}" r="170"/><circle cx="${width / 2}" cy="${centre}" r="130"/>`}<path d="M40 ${rule}H${width - 40}"/></g>
    <g fill="${ink}">
      ${card ? '' : text('BOOKLET', 40, 65, 14, measure)}
      ${headline(album.title, 40, card ? 85 : height - 90, 32, measure)}
      ${text(album.artist, 40, card ? 123 : height - 52, 16, measure)}
      ${text(joinMeta(album.year, album.genre), 40, card ? 150 : height - 25, 10, measure)}
    </g>
  </svg>`)
}

// 内页大部分被光盘挡住，因此把图形放大成围绕光盘的边框，文字放在左侧色带和四角露出的区域。
// 塑料盒的光盘靠右，纸盒的光盘居中，Digipak 的托盘只露出两侧各 7.5 mm。
function insideBackArtwork(album: ArtworkDetails): string {
  const style = getPackagingStyle(album)
  const color = escapeXml(album.color)
  const ink = escapeXml(album.ink)
  const accent = escapeXml(style.accent)
  const type = getCaseType(album)
  const [width, height] = backSize(album)
  const sleeve = type === 'sleeve'
  const [cx, cy] = [discCenterOnInlayMm(album) * UNITS_PER_MM, height / 2]
  const band = sleeve ? 40 : type === 'digipak' ? 37 : 64
  const left = band + 28
  // a sleeve's disc is as wide as the sleeve, and a pocket covers its foot: only the upper corners show
  const [top, right] = sleeve ? [30, width - 24] : [36, width - 40]
  // how far a corner's line can run before it goes under the disc
  const reach = (y: number) => Math.sqrt(Math.max(0, 304 ** 2 - (y - cy) ** 2))
  const fromLeft = (y: number) => cx - reach(y) - left
  const fromRight = (y: number) => right - cx - reach(y)
  const hex = /^#[\da-f]{6}$/i
  const print = hex.test(color) && hex.test(ink) && hex.test(accent) && contrast(accent, color) < 1.5 ? readableOn(accent, color, ink) : color
  const spine = joinMeta(album.artist, album.title)
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" data-cd-inside="back" data-case="${type}" width="${width * 2}" height="${height * 2}" viewBox="0 0 ${width} ${height}"${textRoot(album.title, album.artist)}>${credits(album)}
    <rect width="${width}" height="${height}" fill="${color}"/>
    <g fill="none" stroke="${accent}" stroke-width="4" opacity=".35" transform="translate(${cx} ${cy}) scale(1.75) translate(-300 -300)">${packagingPattern(style.id)}</g>
    <g fill="none" stroke="${ink}" opacity=".25"><circle cx="${cx}" cy="${cy}" r="312"/><circle cx="${cx}" cy="${cy}" r="328" stroke-dasharray="2 6"/></g>
    <rect width="${band}" height="${height}" fill="${accent}"/>
    ${sleeve
      ? vertical(spine, band / 2, 18, 165, { max: 13, min: 9, align: 'start', fill: print, font: 'sans-serif' })
      : vertical(spine, band / 2, height / 2, 500, { max: 15, min: 9, fill: print, font: 'sans-serif' })}
    <g fill="${ink}">
      ${text('ORIGINAL RECORDINGS', left, top, sleeve ? 9 : 10, fromLeft(top - 4))}
      ${text(joinMeta(album.year, album.genre), right, top, sleeve ? 9 : 10, fromRight(top - 4), { anchor: 'end' })}
      ${text(copyright(album), left, height - 40, 10, fromLeft(height - 44))}
      ${text('ALL RIGHTS RESERVED', left, height - 24, 8, fromLeft(height - 28))}
      ${text(DISC_FORMAT_MARK[getDiscFormat(album.discs?.[0] ?? {})], right, height - 24, 8, fromRight(height - 28), { anchor: 'end' })}
    </g>
  </svg>`)
}

export function getSpineArtwork(
  album: ArtworkDetails & Pick<Album, 'spineUrl' | 'rightSpineUrl'>,
  side: 'left' | 'right',
  /** what a print style has under the type, see SpineDesign */
  ground?: (width: number, height: number) => string,
): string {
  const uploaded = side === 'left' ? album.spineUrl : album.rightSpineUrl
  if (uploaded) return uploaded
  const width = getSpineDepth(album) * 2
  // Match the case lettering in this sheet's 600-unit coordinate system.
  const max = Math.min(SPINE_TYPE_MM * 600 / SPINE_HEIGHT_MM, width * .62)
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" data-cd-spine="${side}" width="${width * 3}" height="1800" viewBox="0 0 ${width} 600"${textRoot(album.title, album.artist)}>${credits(album)}
    <rect width="${width}" height="600" fill="${escapeXml(album.color)}"/>${ground ? `<g transform="scale(.5)">${ground(width * 2, 1200)}</g>` : ''}
    ${vertical(joinMeta(album.artist, album.title), width / 2, 300, 540, { max, min: Math.min(9, width * .5), fill: escapeXml(album.ink), font: 'sans-serif' })}
  </svg>`)
}
