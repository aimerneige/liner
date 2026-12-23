import { useRef, type CSSProperties } from 'react'
import { printedCover, sized, type Album } from '../api/client'
import { useT } from '../i18n'
import type { BoxEntry } from '../lib/shelf'
import { caseThicknessMm, useSpineColor } from './useSpine'
import './boxset.css'

/** The board a box is made of, and how much taller than a case that makes it. */
export const BOX_WALL_MM = 3
export const BOX_HEIGHT_MM = 125 + BOX_WALL_MM * 2
/** On the shelf a very large box is drawn no wider than this. */
const SHELF_MAX_MM = 240

/** Room for the cases in it side by side, and the box around them. */
export const boxWidthMm = (albums: Album[]) => albums.reduce((mm, a) => mm + caseThicknessMm(a), 0) + 1 + BOX_WALL_MM * 2
export const boxShelfMm = (albums: Album[]) => Math.min(SHELF_MAX_MM, boxWidthMm(albums))

/** The album whose cover is printed on the box. */
export const boxCover = (box: BoxEntry) => box.albums.find((a) => a.id === box.cover) ?? box.albums[0]

/** Who the box is by, if all of it is by the same. */
export const boxArtist = (box: BoxEntry) => (box.albums.every((a) => a.artist === box.albums[0].artist) ? box.albums[0].artist : '')

/**
 * What is printed on the side of the box that faces out: a picture of its own,
 * or else one of its covers and the title, on a narrow box the title alone.
 */
export function BoxPrint({ box, mm }: { box: BoxEntry; mm: number }) {
  const t = useT()
  const ref = useRef<HTMLSpanElement>(null)
  const cover = boxCover(box)
  const colors = useSpineColor(cover, ref)
  const shape = mm < 70 ? 'narrow' : mm > BOX_HEIGHT_MM * 1.45 ? 'wide' : 'square'
  const artist = boxArtist(box)
  if (box.image)
    return (
      <span ref={ref} className="bx-print" data-shape="picture" style={{ '--sbg': colors.color } as CSSProperties}>
        <img key={box.image} src={sized(box.image, 800)} loading="lazy" alt="" draggable={false} />
      </span>
    )
  const src = shape === 'narrow' ? undefined : sized(printedCover(cover), 800)
  return (
    <span ref={ref} className="bx-print" data-shape={shape} style={{ '--sbg': colors.color, '--sink': colors.ink } as CSSProperties}>
      {src && <img key={src} src={src} loading="lazy" alt="" draggable={false} />}
      <span className="bx-title">
        <b>{box.name || t('library.cabinet.box')}</b>
        {artist && <i>{artist}</i>}
      </span>
    </span>
  )
}
