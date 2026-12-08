// Bridge between Liner's API and cd-cabinet's album model.
//
// cd-cabinet keeps whole albums (artwork as data URLs) in IndexedDB. In Liner
// the music, tags and track list come from Navidrome and the packaging lives
// on the server, so this maps API views to cd-cabinet albums and turns an
// edited album back into the API calls that persist the difference.
import { api, sized, type Album as LinerAlbum, type AlbumDetail, type Packaging, type Song } from '../api/client'
import { fmtTime } from '../lib/format'
import type { Album, AlbumDisc, ArtworkPalette, ArtworkTheme, BookletPage, LinerSource } from './types/album'
import { generateCover, getGeneratedCoverStyle, type CoverStyle } from './lib/generatedCover'

export const DEFAULT_COLOR = '#7a8273'
export const DEFAULT_INK = '#f0eadb'

/** cabinet track id → Liner song, for playback */
export const songs = new Map<string, Song>()

const sizedUrl = (url: string | undefined, size: number) => sized(url, size) ?? ''
const isUploaded = (url?: string) => !!url && url.startsWith('/api/assets/')

function packagingFields(p: Packaging | undefined) {
  return {
    bookletFormat: p?.bookletFormat === 'sheet' ? ('sheet' as const) : undefined,
    spineWidthMm: typeof p?.spineWidthMm === 'number' ? p.spineWidthMm : undefined,
    obiEnabled: typeof p?.obiEnabled === 'boolean' ? p.obiEnabled : undefined,
    obiDimensions: p?.obiDimensions,
    artworkTheme: p?.artworkTheme as ArtworkTheme | undefined,
    artworkPalette: p?.artworkPalette as ArtworkPalette | undefined,
    coverSwatches: Array.isArray(p?.coverSwatches) ? p.coverSwatches : undefined,
  }
}

function cover(v: LinerAlbum, details: Pick<Album, 'title' | 'artist' | 'year' | 'genre'>) {
  if (isUploaded(v.coverUrl)) return v.coverUrl
  const style = v.packaging?.coverStyle
  if (style) return generateCover(details, style as CoverStyle)
  return sizedUrl(v.coverUrl, 600)
}

function base(v: LinerAlbum, prev?: Album): Album {
  const details = { title: v.name, artist: v.artist, year: v.year ?? 0, genre: v.genre ?? '' }
  const style = v.packaging?.coverStyle
  return {
    ...prev,
    ...details,
    artists: [v.artist],
    coverUrl: cover(v, details),
    spineUrl: v.spineUrl,
    color: v.color || style?.color || prev?.color || DEFAULT_COLOR,
    ink: v.ink || style?.ink || prev?.ink || DEFAULT_INK,
    ...packagingFields(v.packaging),
    id: v.id,
    shelfId: prev?.shelfId ?? 'shelf-1',
    order: prev?.order ?? 0,
    tracks: prev?.tracks ?? [],
    liner: {
      detailed: false,
      navidromeCoverUrl: sizedUrl(v.sourceCoverUrl, 600),
      original: { title: v.name, artist: v.artist, year: v.year, genre: v.genre },
      notes: '',
      obiText: '',
      assets: {},
      discNos: [1],
      canEdit: false,
      ...prev?.liner,
    },
  }
}

/** shelf entry from the album list */
export function fromSummary(v: LinerAlbum, prev?: Album): Album {
  const a = base(v, prev)
  // keep artwork that only the detail view knows about
  return prev?.liner?.detailed ? { ...a, coverUrl: cover(v, a) || a.coverUrl, spineUrl: v.spineUrl } : a
}

/** full album: discs, tracks, packaging artwork and booklet */
export function fromDetail(d: AlbumDetail, prev?: Album): Album {
  const a = base(d, prev)
  const assets: LinerSource['assets'] = {}
  for (const as of d.assets) assets[as.kind === 'disc' ? `disc:${as.discNo ?? 1}` : as.kind] = { id: as.id, url: as.url }
  const formats = d.packaging?.discFormats ?? {}
  const discs: AlbumDisc[] = (d.discs.length ? d.discs : [{ no: 1, tracks: [] }]).map((disc) => ({
    id: `${d.id}-disc-${disc.no}`,
    title: disc.title,
    format: formats[disc.no] === 'dvd' || formats[disc.no] === 'bd' ? (formats[disc.no] as AlbumDisc['format']) : undefined,
    labelUrl: assets[`disc:${disc.no}`]?.url,
    tracks: disc.tracks.map((s) => {
      songs.set(s.id, s)
      return { id: s.id, title: s.title, duration: fmtTime(s.duration) }
    }),
  }))
  return {
    ...a,
    bookletBackUrl: assets.booklet_back?.url,
    backCoverUrl: assets.back?.url,
    backInsideUrl: assets.back_inside?.url,
    spineUrl: assets.spine?.url,
    rightSpineUrl: assets.spine_right?.url,
    obiUrl: assets.obi?.url,
    bookletPages: d.booklet.map((p) => ({ id: String(p.id), title: p.title, text: p.text, imageUrl: p.imageUrl })),
    discs,
    tracks: discs.flatMap((disc) => disc.tracks),
    liner: {
      detailed: true,
      navidromeCoverUrl: sizedUrl(d.sourceCoverUrl, 600),
      original: { title: d.original.name, artist: d.original.artist, year: d.original.year, genre: d.original.genre },
      notes: d.notes,
      obiText: d.obiText,
      assets,
      discNos: discs.map((_, i) => d.discs[i]?.no ?? 1),
      canEdit: d.canEdit,
    },
  }
}

export async function dataUrlToBlob(url: string): Promise<Blob> {
  return (await fetch(url)).blob()
}

const serverPageId = (page: BookletPage) => (/^\d+$/.test(page.id) ? Number(page.id) : null)

/** Persist the difference between an album before and after editing. */
export async function saveToLiner(next: Album, prev: Album): Promise<void> {
  const src = prev.liner
  if (!src?.detailed) throw new Error('album details are not loaded')
  const id = next.id

  // 1. artwork slots: data URL = new crop to upload; empty = back to generated
  const slot = async (key: string, kind: Parameters<typeof api.uploadAsset>[1], url: string | undefined, disc?: number) => {
    const old = src.assets[key]
    if (url?.startsWith('data:')) await api.uploadAsset(id, kind, await dataUrlToBlob(url), disc)
    else if (!url && old) await api.deleteAsset(old.id)
  }
  const generated = getGeneratedCoverStyle(next.coverUrl)
  if (next.coverUrl.startsWith('data:') && !generated) await slot('cover', 'cover', next.coverUrl)
  else if ((generated || next.coverUrl === src.navidromeCoverUrl) && src.assets.cover) await api.deleteAsset(src.assets.cover.id)
  await slot('booklet_back', 'booklet_back', next.bookletBackUrl)
  await slot('back', 'back', next.backCoverUrl)
  await slot('back_inside', 'back_inside', next.backInsideUrl)
  await slot('spine', 'spine', next.spineUrl)
  await slot('spine_right', 'spine_right', next.rightSpineUrl)
  await slot('obi', 'obi', next.obiEnabled === false ? undefined : next.obiUrl)
  const discs = next.discs ?? []
  for (const [i, disc] of discs.entries()) {
    const no = src.discNos[i] ?? i + 1
    await slot(`disc:${no}`, 'disc', disc.labelUrl, no)
  }

  // 2. metadata: an override is stored only where it differs from Navidrome
  const o = src.original
  const discFormats: Record<string, string> = {}
  discs.forEach((disc, i) => {
    if (disc.format && disc.format !== 'cd') discFormats[String(src.discNos[i] ?? i + 1)] = disc.format
  })
  const packaging: Packaging = {
    bookletFormat: next.bookletFormat,
    spineWidthMm: next.spineWidthMm,
    obiEnabled: next.obiEnabled,
    obiDimensions: next.obiEnabled ? next.obiDimensions : undefined,
    artworkTheme: next.artworkTheme,
    artworkPalette: next.artworkPalette,
    coverSwatches: next.coverSwatches,
    coverStyle: generated ?? undefined,
    discFormats: Object.keys(discFormats).length ? discFormats : undefined,
  }
  await api.saveAlbumMeta(id, {
    title: next.title !== o.title ? next.title : '',
    artist: next.artist !== o.artist ? next.artist : '',
    year: next.year && next.year !== o.year ? next.year : 0,
    genre: next.genre && next.genre !== o.genre ? next.genre : '',
    color: next.color,
    ink: next.ink,
    notes: src.notes,
    obiText: src.obiText,
    packaging: JSON.parse(JSON.stringify(packaging)),
  })

  // 3. booklet pages
  const before = new Map((prev.bookletPages ?? []).map((p) => [p.id, p]))
  const after = next.bookletPages ?? []
  const keep = new Set(after.map((p) => p.id))
  for (const page of prev.bookletPages ?? []) {
    const pid = serverPageId(page)
    if (pid !== null && !keep.has(page.id)) await api.deleteBookletPage(pid)
  }
  const order: number[] = []
  for (const page of after) {
    const pid = serverPageId(page)
    const old = before.get(page.id)
    const file = page.imageUrl?.startsWith('data:') ? await dataUrlToBlob(page.imageUrl) : undefined
    if (pid !== null && old) {
      const removeImage = !page.imageUrl && !!old.imageUrl
      if (page.title !== old.title || page.text !== old.text || file || removeImage)
        await api.updateBookletPage(pid, { title: page.title, text: page.text, file, removeImage })
      order.push(pid)
    } else {
      const known = new Set(order)
      const res = await api.addBookletPage(id, { title: page.title, text: page.text, file })
      const added = res.booklet.filter((p) => !known.has(p.id) && !before.has(String(p.id)))
      const created = added[added.length - 1]
      if (created) order.push(created.id)
    }
  }
  if (order.length > 1) await api.reorderBooklet(id, order)
}
