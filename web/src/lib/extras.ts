import type { AlbumDetail, BookletPage, Extra, ExtraFormat, ExtraKind } from '../api/client'
import { t as defaultT, type TranslateFn } from '../i18n'

export const EXTRA_KINDS: ExtraKind[] = ['photobook', 'card', 'ticket', 'postcard', 'sticker', 'poster', 'other']
export const EXTRA_FORMATS: ExtraFormat[] = ['card', 'booklet', 'accordion', 'sheet']

/** what a thing of this kind usually is */
export const usualFormat = (kind: ExtraKind): ExtraFormat => (kind === 'photobook' ? 'booklet' : kind === 'poster' ? 'sheet' : 'card')

export const extraName = (x: Pick<Extra, 'kind' | 'title'>, t: TranslateFn = defaultT) => x.title || t(`packaging.extras.kinds.${x.kind}`)

/** the extras there is something to see of */
export const shownExtras = (album: AlbumDetail | undefined): Extra[] => album?.extras.filter((x) => x.pages.some((p) => p.imageUrl)) ?? []

export interface Card {
  front: BookletPage
  back?: BookletPage
}

/** The cards of an extra: one for every picture, or for every two. */
export function cardsOf(x: Pick<Extra, 'pages' | 'singleSided'>): Card[] {
  const pages = x.pages.filter((p) => p.imageUrl)
  if (x.singleSided) return pages.map((front) => ({ front }))
  return pages.flatMap((front, i) => (i % 2 ? [] : [{ front, back: pages[i + 1] }]))
}
