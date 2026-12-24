// Liner album → the input of the packaging artwork generators.
//
// Not every album has a back insert, spine, disc label or OBI scan (most have
// only a cover from Navidrome). The generators draw the missing parts in the
// album's colours, so every case in the cabinet looks complete.
import { DISPLAY_COPY, sized, type Album, type AlbumDetail, type Disc, type Packaging } from '../api/client'
import { getSpineColor } from '../lib/cache'
import { fmtTime } from '../lib/format'
import { getCaseSpec } from './album'
import { getArtworkPalette } from './generatedCover'
import { ARTWORK_STYLES, type Album as PackAlbum, type AlbumDisc, type ArtworkPalette, type ArtworkPattern, type ArtworkScreen, type ArtworkStyle, type ArtworkTheme, type CaseType, type TrayConfig } from './types'

export type { PackAlbum }

const isDetail = (a: Album | AlbumDetail): a is AlbumDetail => 'discs' in a

/** a stable, muted colour per album, as #rrggbb (the generators need hex) */
export function hashHex(id: string): string {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  const hue = (h >>> 0) % 360
  const [s, l] = [0.38, 0.34]
  const f = (n: number) => {
    const k = (n + hue / 30) % 12
    const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return `#${f(0)}${f(8)}${f(4)}`
}

/** case colour and ink: chosen palette > editor's colours > sampled from cover > hash */
export function caseColors(a: Album): { color: string; ink: string } {
  const p = a.packaging
  const palette = getArtworkPalette(p?.artworkPalette as ArtworkPalette | undefined, p?.coverSwatches)
  if (palette) return { color: palette.color, ink: palette.ink }
  const sampled = getSpineColor(a.id)
  return {
    color: a.color || sampled?.[0] || hashHex(a.id),
    ink: a.ink || sampled?.[1] || '#f5f3ee',
  }
}

export function discFormat(a: Album, no: number): AlbumDisc['format'] {
  const f = a.packaging?.discFormats?.[String(no)]
  return f === 'dvd' || f === 'bd' ? f : undefined
}

/** the disc picker's label: "DISC 2", or "DISC 2 · BD" for a video disc */
export function discTag(a: Album, d: Disc): string {
  const f = d.extra ?? discFormat(a, d.no)
  return f && f !== 'cd' ? `DISC ${d.no} · ${f.toUpperCase()}` : `DISC ${d.no}`
}

/**
 * The number of the disc to show: the one picked, or else the album's first.
 * One volume of a box set tagged as its own album may hold only disc 4.
 */
export const shownDiscNo = (discs: Disc[] | undefined, picked: number) =>
  !discs?.length || discs.some((d) => d.no === picked) ? picked : discs[0].no

/** a disc with no audio in Navidrome: it can be looked at but not played */
export const isSilentDisc = (d: Disc | undefined) => !!d && d.tracks.length === 0

// Translate the old presets only at the API boundary. Explicit tray settings win.
function traySettings(p: Packaging = {}, albumColor: string): Partial<TrayConfig> {
  if (!p.trayType) {
    if (p.trayStyle === 'white') return { trayType: 'solid', trayColor: '#f3f1ea' }
    if (p.trayStyle === 'colored') return { trayType: 'solid', trayColor: albumColor }
    if (p.trayStyle === 'dark') return { trayType: 'solid' }
  }
  return { trayType: p.trayType, trayColor: p.trayColor }
}

/** the album's own print style; none: whatever this browser is set to */
export const artworkStyle = (p?: Packaging): ArtworkStyle | undefined =>
  ARTWORK_STYLES.find((style) => style === p?.artworkStyle)

// Expand the old all-or-nothing setting before editing a single sheet.
export function individualPackaging(a: Album): Packaging {
  const p = a.packaging ?? {}
  if (!p.blankCase || !getCaseSpec(p).hasPlasticShell) return p
  const discs = isDetail(a) ? a.discs : [{ no: 1, artUrl: a.discUrl }]
  return {
    ...p, blankCase: undefined, obiEnabled: false, slipcaseEnabled: false,
    blankPanels: ['front', 'booklet_back', 'back', 'back_inside', 'spine', 'spine_right', 'spine_inside', 'spine_right_inside'],
    blankDiscs: discs.filter(d =>
      !d.artUrl && !(a.coverUrl && p.discCoverFill?.[d.no]) &&
      !(isDetail(a) && a.assets.some(asset => asset.kind === 'disc' && asset.discNo === d.no))
    ).map(d => d.no),
  }
}

// The disc outside the case (album card, album page and player) uses the same label.
export function recordableLabel(a: Album, no: number) {
  if (!individualPackaging(a).blankDiscs?.includes(no) || discFormat(a, no)) return
  if (isDetail(a) && a.discs.some((d) => d.no === no && d.extra && d.extra !== 'cd')) return
  return { recordable: true as const, no: isDetail(a) && a.discs.length > 1 ? no : undefined }
}

export function packAlbum(a: Album | AlbumDetail): PackAlbum {
  const p = individualPackaging(a)
  const colors = caseColors(a)
  const find = (kind: string, disc?: number) =>
    isDetail(a) ? a.assets.find((x) => x.kind === kind && (disc === undefined || x.discNo === disc))?.url : undefined
  const coverLabel = (no: number) =>
    p?.discCoverFill?.[String(no)] && a.coverUrl ? sized(a.coverUrl, 600) : undefined
  const discs: AlbumDisc[] = isDetail(a)
    ? (a.discs.length ? a.discs : [{ no: 1, tracks: [] }]).map((d) => ({
        id: `${a.id}-${d.no}`,
        no: d.no,
        title: d.title,
        format: d.extra ?? discFormat(a, d.no),
        labelUrl: find('disc', d.no) ?? coverLabel(d.no),
        tracks: d.tracks.map((t) => ({ id: t.id, title: t.title, duration: fmtTime(t.duration) })),
      }))
    : [
        { id: `${a.id}-1`, format: discFormat(a, 1), labelUrl: a.discUrl ?? coverLabel(1), tracks: [] },
        // bonus video discs count towards the case thickness on the shelf too
        ...(p?.extraDiscs ?? [])
          .filter((x) => x.no > 1)
          .map((x) => ({ id: `${a.id}-${x.no}`, title: x.title, format: x.format, labelUrl: coverLabel(x.no), tracks: [] })),
      ]
  return {
    id: a.id,
    title: a.name,
    artist: a.artist,
    year: a.year ?? 0,
    genre: a.genre ?? '',
    coverUrl: sized(a.coverUrl, 600) ?? '',
    frontCoverUrl: sized(find('front') ?? a.caseCoverUrl, 600),
    ...colors,
    backCoverUrl: find('back'),
    backInsideUrl: find('back_inside'),
    bookletBackUrl: find('booklet_back'),
    spineUrl: find('spine') ?? a.spineUrl,
    rightSpineUrl: find('spine_right') ?? a.rightSpineUrl,
    spineInsideUrl: find('spine_inside'),
    rightSpineInsideUrl: find('spine_right_inside'),
    obiUrl: find('obi') ?? a.obiUrl,
    obiEnabled: p?.obiEnabled,
    obiReversed: p?.obiReversed,
    obiText: isDetail(a) && a.obiText ? a.obiText : undefined,
    obiDimensions: p?.obiDimensions,
    slipcaseEnabled: p?.slipcaseEnabled,
    slipcaseUrl: find('slipcase') ?? a.slipcaseUrl,
    slipcaseFolds: p?.slipcaseFolds,
    slipcaseTopUrl: find('slipcase_top'),
    slipcaseBottomUrl: find('slipcase_bottom'),
    slipcaseColor: p?.slipcaseColor,
    caseType: p?.caseType as CaseType | undefined,
    ...traySettings(p, colors.color),
    caseThicknessMm: p?.caseThicknessMm,
    spineWidthMm: p?.spineWidthMm,
    artworkStyle: artworkStyle(p),
    artworkScreen: p?.artworkScreen as ArtworkScreen | undefined,
    artworkPattern: p?.artworkPattern as ArtworkPattern | undefined,
    blankPanels: p.blankPanels,
    blankDiscs: p.blankDiscs,
    artworkTheme: p?.artworkTheme as ArtworkTheme | undefined,
    artworkPalette: p?.artworkPalette as ArtworkPalette | undefined,
    coverSwatches: p?.coverSwatches,
    bookletPageCount: isDetail(a) ? a.booklet?.length : undefined,
    bookletFormat: p?.bookletFormat,
    bookletOpens: p?.bookletOpens,
    bookletBackTurn: p?.bookletBackTurn,
    shelfId: '',
    order: 0,
    discs,
    tracks: discs.flatMap((d) => d.tracks),
  }
}

const SCANS = [
  'backCoverUrl', 'backInsideUrl', 'bookletBackUrl', 'spineUrl', 'rightSpineUrl', 'spineInsideUrl', 'rightSpineInsideUrl',
  'obiUrl', 'slipcaseUrl', 'slipcaseTopUrl', 'slipcaseBottomUrl',
] as const satisfies readonly (keyof PackAlbum)[]

/** The album with its scans as the compressed copies that are shown, not the originals. */
export function displayCopies(pack: PackAlbum): PackAlbum {
  const out = { ...pack }
  for (const key of SCANS) out[key] = sized(pack[key], DISPLAY_COPY)
  out.discs = pack.discs?.map((d) => (typeof d.labelUrl === 'string' ? { ...d, labelUrl: sized(d.labelUrl, DISPLAY_COPY) } : d))
  return out
}
