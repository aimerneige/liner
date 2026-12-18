// The "geometric" print style: the album's colour, serif titles and one
// geometric motif. This file lays out the standard jewel case; other cases have
// different proportions and ways of being folded, see classicCases.ts.
import type { Album, AlbumDisc } from './types'
import { getCaseType, getSpineDepth } from './album'
import { caseBack, caseDisc, caseInner } from './classicCases'
import { DISC_FORMAT_MARK, getDiscCountLabel, getDiscFormat, LABEL_INNER_RATIO, LABEL_OUTER_RATIO } from './disc'
import { blend, coverDesign, coverStyles, getPackagingStyle, opening, packagingPattern, readableOn, type ArtworkDetails, type CoverStyle } from './motifs'
import { getObiLayout } from './obi'
import { block, clip, escapeXml, fit, joinMeta, textRoot, SERIF, svgUrl, text, trackList, vertical } from './typeset'

export { artworkPalettes, artworkThemes, coverPaletteIds, getArtworkPalette, getCoverPalettes, getGeneratedCoverStyle, randomCoverStyle, type CoverStyle } from './motifs'
export { joinMeta } from './typeset'

const credits = (album: Pick<Album, 'artist' | 'title'>) => `<title>${escapeXml(joinMeta(album.artist, album.title))}</title>`

export function generateCover(
  details: Pick<Album, 'title' | 'artist' | 'year' | 'genre'>,
  style: CoverStyle,
): string {
  const { color, ink, accent } = style
  const original = coverStyles.find((item) => item.id === style.id)
  // 图形和配色独立选择后，封面需携带实际配色，重新编辑时才能原样恢复。
  const colors = color === original?.color && ink === original.ink && accent === original.accent
    ? '' : ` data-cd-colors="${escapeXml(`${color},${ink},${accent}`)}"`
  const title = fit(details.title, 520, { max: 40, min: 20, lines: 2 })
  const svg = `${opening(style)}${colors} width="1000" height="1000" viewBox="0 0 600 600"${textRoot(details.title, details.artist)}>${credits(details)}
    <rect width="600" height="600" fill="${color}"/>
    <rect x="18" y="18" width="564" height="564" fill="none" stroke="${ink}" opacity=".3"/>
    ${coverDesign(style)}
    <g fill="${ink}">
      ${text(clip(details.artist, 18, 520), 40, 65, 18)}
      ${block(title, 40, 523 - (title.lines.length - 1) * title.size * 1.14, { font: SERIF })}
      ${text(joinMeta(details.year, details.genre, 'STEREO'), 40, 556, 11)}
    </g>
  </svg>`
  return svgUrl(svg)
}

export function getDiscArtwork(album: ArtworkDetails, disc: AlbumDisc): string {
  if (disc.labelUrl) return disc.labelUrl
  const own = caseDisc(album, disc)
  if (own) return own
  const style = getPackagingStyle(album)
  const color = escapeXml(album.color)
  const ink = escapeXml(album.ink)
  const { accent } = style
  // 只在实物的印刷范围内着色：内径 23 mm、外径 116 mm，其余保持透明。
  const inner = Math.round(LABEL_INNER_RATIO * 300 * 1000) / 1000
  const outer = Math.round(LABEL_OUTER_RATIO * 300 * 1000) / 1000
  // Put the real track sequence around the label, leaving the mirror band clear.
  const legend = disc.tracks.map((track, i) => String(i + 1).padStart(2, '0') + '  ' + track.title).join('   •   ')
  const arc = legend ? `<path id="credits" d="M 300 21 A 279 279 0 1 1 299.99 21" fill="none"/>
    <text font-family="sans-serif" font-size="10" letter-spacing="1" fill="${ink}" opacity=".87" text-anchor="middle">
      <textPath href="#credits" startOffset="50%">${escapeXml(clip(legend, 11.6, 1640))}</textPath>
    </text>` : ''
  const title = fit(album.title, 340, { max: 32, min: 16, lines: 2 })
  const titleTop = 200 - (title.lines.length - 1) * title.size * 1.14
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" data-cd-disc="${style.custom ? 'custom' : style.id}" width="1000" height="1000" viewBox="0 0 600 600"${textRoot(album.title, album.artist, legend)}>${credits(album)}
    <defs><mask id="disc-print"><circle cx="300" cy="300" r="${outer}" fill="white"/><circle cx="300" cy="300" r="${inner}" fill="black"/></mask></defs>
    <g mask="url(#disc-print)">
      <circle cx="300" cy="300" r="${outer}" fill="${color}"/>
      <g fill="none" stroke="${accent}" stroke-width="3" opacity=".4">${packagingPattern(style.id)}</g>
      <g fill="none" stroke="${ink}" opacity=".4"><circle cx="300" cy="300" r="265"/><circle cx="300" cy="300" r="82"/></g>
      ${arc}
      <g fill="${ink}">
        ${text(clip(album.artist, 17, 300), 300, titleTop - title.size - 12, 17, { anchor: 'middle' })}
        ${block(title, 300, titleTop, { font: SERIF, anchor: 'middle' })}
        ${text(clip(disc.title ?? DISC_FORMAT_MARK[getDiscFormat(disc)], 13, 340), 300, 432, 13, { anchor: 'middle' })}
        ${text(clip(joinMeta(album.year, album.genre), 12, 250), 300, 470, 12, { anchor: 'middle' })}
      </g>
    </g>
  </svg>`)
}

export function getBackCoverArtwork(album: ArtworkDetails & Pick<Album, 'backCoverUrl' | 'tracks'>): string {
  if (album.backCoverUrl) return album.backCoverUrl
  const own = caseBack(album)
  if (own) return own
  const style = getPackagingStyle(album)
  const color = escapeXml(album.color)
  const ink = escapeXml(album.ink)
  const { accent } = style
  const title = fit(album.title, 610, { max: 32, min: 18, lines: 2 })
  const top = 112 + (title.lines.length - 1) * title.size * 1.14
  const list = trackList(album.discs?.length ? album.discs : [{ id: '', tracks: album.tracks }], 40, top + 34, 610, 528 - top - 34, {
    max: 14, min: 8.5, maxColumns: 3, maxColumnWidth: 375, gap: 26,
  })
  // the motif takes the room a single column leaves
  const emblem = list.columns < 2
    ? `<svg x="445" y="${(top + 34 + 528) / 2 - 100}" width="200" height="200" viewBox="100 85 400 400">${coverDesign({ id: style.id, color, ink, accent })}</svg>` : ''
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" data-cd-back="${style.custom ? 'custom' : style.id}" width="1380" height="1180" viewBox="0 0 690 590"${textRoot(album.title, album.artist)}>${credits(album)}
    <rect width="690" height="590" fill="${color}"/>
    <rect x="18" y="18" width="654" height="554" fill="none" stroke="${ink}" opacity=".3"/>
    ${emblem}
    <g fill="${ink}">
      ${text(clip(album.artist, 18, 610), 40, 65, 18)}
      ${block(title, 40, 112, { font: SERIF })}
      ${list.svg}
      ${text(joinMeta(album.year, getDiscCountLabel(album.discs ?? []), album.genre), 40, 555, 11)}
    </g>
  </svg>`)
}

export function getObiArtwork(album: ArtworkDetails & Pick<Album, 'obiUrl'>): string {
  if (album.obiUrl) return album.obiUrl
  const style = getPackagingStyle(album)
  // On board the strip would vanish into the print below it: use the reverse colours there.
  const reversed = getCaseType(album) !== 'jewel'
  const paper = escapeXml(reversed ? album.ink : album.color)
  const print = escapeXml(reversed ? album.color : album.ink)
  const { depth, width, height, backWidth, frontWidth } = getObiLayout(album)
  const discLabel = joinMeta(album.year, getDiscCountLabel(album.discs ?? []))
  const format = DISC_FORMAT_MARK[getDiscFormat(album.discs?.[0] ?? {})].split(' · ')[0]
  const panel = (side: 'back' | 'spine' | 'front', x: number, w: number) => {
    const spine = side === 'spine'
    const room = w - 6
    // a line too narrow for its words is left out, never squeezed
    const small = (value: string, y: number, size: number, fill = print) => {
      const set = fit(value, room, { max: size, min: 3.4 })
      return room >= 14 && !set.lines[0]?.endsWith('…') ? text(value, w / 2, y, set.size, { anchor: 'middle', fill }) : ''
    }
    const big = Math.min(22, w * (spine ? 0.62 : 0.3))
    const [from, to] = [48, height - 66]
    const main = side === 'back' ? album.artist : album.title
    const second = side === 'front' ? joinMeta(album.artist) : discLabel
    const wide = !spine && w >= 34
    const emblem = Math.min(room, 38)
    return `<g data-obi-panel="${side}" transform="translate(${x} 0)">
      <rect width="${w}" height="${height}" fill="${paper}"/>
      <rect y="22" width="${w}" height="19" fill="${print}"/>
      ${small(format, 14, 5)}
      ${small(side === 'front' ? album.obiText?.trim() || 'STEREO' : 'STEREO', 34, 8, paper)}
      ${vertical(main, wide ? w * 0.36 : w / 2, (from + to) / 2, to - from - 4, { max: big, min: Math.min(big, spine ? 4 : 8), font: SERIF, fill: print })}
      ${wide ? vertical(second, w * 0.76, (from + to) / 2, to - from - 4, { max: 9, min: 6, fill: print, opacity: 0.85 }) : ''}
      ${emblem >= 14 ? `<svg x="${(w - emblem) / 2}" y="${height - 43 - emblem / 2}" width="${emblem}" height="${emblem}" viewBox="100 85 400 400">${coverDesign({ id: style.id, color: paper, ink: print, accent: style.accent })}</svg>`
        : `<circle cx="${w / 2}" cy="${height - 43}" r="${Math.max(1.5, w * 0.16)}" fill="${style.accent}"/>`}
      <path d="M${Math.min(4, w * 0.2)} ${height - 22}H${Math.max(w * 0.8, w - 4)}" stroke="${print}" opacity=".45"/>
      ${small(discLabel, height - 13, 5.5)}
      ${small(album.genre, height - 5.5, 5)}
    </g>`
  }
  // 展开图按后折页、侧脊、前折页排列，使用与 3D 纸带一致的实际尺寸。
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" data-cd-obi="${style.custom ? 'custom' : style.id}" width="${width * 3}" height="${height * 3}" viewBox="0 0 ${width} ${height}"${textRoot(album.title, album.artist)}>${credits(album)}
    ${panel('back', 0, backWidth)}
    ${panel('spine', backWidth, depth)}
    ${panel('front', backWidth + depth, frontWidth)}
  </svg>`)
}

export function getInnerArtwork(
  album: ArtworkDetails & Pick<Album, 'bookletBackUrl' | 'backInsideUrl'>,
  side: 'booklet' | 'back',
): string {
  const uploaded = side === 'booklet' ? album.bookletBackUrl : album.backInsideUrl
  if (uploaded) return uploaded
  const own = caseInner(album, side)
  if (own) return own
  const color = escapeXml(album.color)
  const ink = escapeXml(album.ink)
  const { id, accent } = getPackagingStyle(album)
  if (side === 'back') return insideBackArtwork(album)
  const title = fit(album.title, 520, { max: 26, min: 16, lines: 2 })
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" data-cd-inside="booklet" width="1000" height="1000" viewBox="0 0 600 600"${textRoot(album.title, album.artist)}>${credits(album)}
    <rect width="600" height="600" fill="${color}"/>
    ${coverDesign({ id, color, ink: blend(album.color, accent, 0.35), accent: blend(album.color, accent, 0.6) })}
    <path d="M40 ${536 - title.lines.length * title.size * 1.14 - 22}H560" stroke="${ink}" opacity=".3"/>
    <g fill="${ink}">
      ${block(title, 40, 536 - (title.lines.length - 1) * title.size * 1.14, { font: SERIF })}
      ${text(clip(joinMeta(album.artist, album.year, album.genre), 13, 520), 40, 564, 13)}
    </g>
  </svg>`)
}

// 盒底内页大部分被光盘挡住：光盘圆心约在 (387, 295)、半径约 300。
// 因此把图形放大成围绕光盘的边框，文字放在左侧色带和四角露出的区域。
function insideBackArtwork(album: ArtworkDetails): string {
  const color = escapeXml(album.color)
  const ink = escapeXml(album.ink)
  const style = getPackagingStyle(album)
  const [cx, cy] = [387, 295]
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" data-cd-inside="back" width="1380" height="1180" viewBox="0 0 690 590"${textRoot(album.title, album.artist)}>${credits(album)}
    <rect width="690" height="590" fill="${color}"/>
    <g fill="none" stroke="${style.accent}" stroke-width="4" opacity=".35" transform="translate(${cx} ${cy}) scale(1.75) translate(-300 -300)">${packagingPattern(style.id)}</g>
    <g fill="none" stroke="${ink}" opacity=".25"><circle cx="${cx}" cy="${cy}" r="312"/><circle cx="${cx}" cy="${cy}" r="328" stroke-dasharray="2 6"/></g>
    <rect width="64" height="590" fill="${style.accent}"/>
    ${vertical(joinMeta(album.artist, album.title), 32, 295, 500, { max: 15, min: 9, fill: readableOn(style.accent, color, ink) })}
    <g fill="${ink}">
      ${text(['℗ & ©', album.year || '', album.artist.trim()].filter(Boolean).join(' '), 92, 566, 9)}
      ${text(joinMeta(album.year, album.genre), 650, 36, 11, { anchor: 'end' })}
      ${text(DISC_FORMAT_MARK[getDiscFormat(album.discs?.[0] ?? {})], 650, 566, 8, { anchor: 'end' })}
    </g>
  </svg>`)
}

export function getSpineArtwork(
  album: ArtworkDetails & Pick<Album, 'spineUrl' | 'rightSpineUrl'>,
  side: 'left' | 'right',
): string {
  const uploaded = side === 'left' ? album.spineUrl : album.rightSpineUrl
  if (uploaded) return uploaded
  const width = getSpineDepth(album) * 2
  return svgUrl(`<svg xmlns="http://www.w3.org/2000/svg" data-cd-spine="${side}" width="${width * 3}" height="1800" viewBox="0 0 ${width} 600"${textRoot(album.title, album.artist)}>${credits(album)}
    <rect width="${width}" height="600" fill="${escapeXml(album.color)}"/>
    ${vertical(joinMeta(album.artist, album.title), width / 2, 300, 540, { max: Math.min(18, width * 0.62), min: 8, fill: escapeXml(album.ink) })}
  </svg>`)
}
