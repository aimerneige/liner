import { api, type AlbumDetail, type Asset, type Original, type OriginalUse } from '../api/client'
import { useT } from '../i18n'
import { checkArtwork } from '../packaging/readArtwork'
import type { PanelId } from '../packaging/sheets'
import { extraName } from './extras'
import { targetDisc, type ScanTarget } from './release'

/**
 * Lets fn cut an original. A new scan is kept as one first, and stays even if
 * the cutting is given up. `source` is the picture to show, valid during fn.
 */
export async function withOriginal<T>(albumId: string, from: File | Original, fn: (original: Original, source: string) => Promise<T>): Promise<T> {
  if (!(from instanceof File)) return fn(from, from.url)
  checkArtwork(from)
  const original = await api.uploadOriginal(albumId, from, from.name)
  // no need to download what was just sent
  const source = URL.createObjectURL(from)
  try {
    return await fn(original, source)
  } finally {
    URL.revokeObjectURL(source)
  }
}

/** Uploaded parts from before originals were kept: only the cut picture is there. */
export const withoutOriginal = (album: Pick<AlbumDetail, 'assets'>) => album.assets.filter((a) => !a.original && !a.source).length

/** A cut of one is the same part of the other, like the server's sameShape: models do not always keep the last few pixels. */
export const sameShape = (a: Pick<Original, 'width' | 'height'>, b: Pick<Original, 'width' | 'height'>) =>
  Math.abs(Math.log((a.width * b.height) / (a.height * b.width))) <= 0.03

/** What the places a scan can go to are called, and the parts cut from one. */
export function usePartNames(album: AlbumDetail) {
  const t = useT()
  const disc = (no: number) => (album.discs.length > 1 ? t('packaging.editor.art.slotDiscNo', { no }) : t('packaging.editor.art.slotDisc'))
  const target = (x: ScanTarget) => {
    const no = targetDisc(x)
    return no !== undefined ? disc(no) : t(`packaging.sheets.names.${x as Exclude<ScanTarget, `disc:${number}`>}`)
  }
  const use = (u: OriginalUse) => {
    if (u.page) {
      const extra = u.extra ? album.extras.find((x) => x.id === u.extra) : undefined
      return t('packaging.prints.page', { part: extra ? extraName(extra, t) : t('packaging.sheets.names.page'), no: u.page })
    }
    if (u.kind === 'disc') return disc(u.discNo ?? 1)
    if (u.kind === 'cover' || u.kind === 'obi' || u.kind === 'slipcase') return t(`packaging.sheets.names.${u.kind}`)
    const sheet = sheetOf[u.kind]
    const panel = t(`packaging.sheets.panels.${u.kind as Exclude<PanelId & Asset['kind'], 'cover'>}`)
    return sheet ? `${t(`packaging.sheets.names.${sheet}`)} · ${panel}` : panel
  }
  return { target, use }
}

/** panels whose names alone do not say which side of the insert or outer case they are on */
const sheetOf: Partial<Record<OriginalUse['kind'], 'inlayInside' | 'slipcase'>> = {
  back_inside: 'inlayInside',
  spine_inside: 'inlayInside',
  spine_right_inside: 'inlayInside',
  slipcase_top: 'slipcase',
  slipcase_bottom: 'slipcase',
}
