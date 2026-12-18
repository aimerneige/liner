import type { CSSProperties } from 'react'
import type { CaseArt } from '../packaging/caseArt'

/**
 * The spine fold of the back insert: the uploaded scan, or the artist and
 * title set vertically in the album's colours.
 */
export function SpinePaper({ art, side = 'left', className }: {
  art: Pick<CaseArt, 'title' | 'year' | 'artist' | 'ink' | 'color' | 'spineUpload' | 'spineRightUpload' | 'spinePrint' | 'spineWidthMm'>
  side?: 'left' | 'right'
  className: string
}) {
  const src = side === 'left' ? art.spineUpload : art.spineRightUpload
  if (src) return <img className={className} data-mesh="spineInlay" src={src} alt="" draggable={false} />
  return (
    <span className={className + ' spine-set'} data-mesh="spineInlay" data-print={art.spinePrint.style} data-wide={(art.spinePrint.style === 'halftone' && art.spineWidthMm >= 14) || undefined} style={{ background: art.color, color: art.ink, '--spine-mark': art.spinePrint.mark } as CSSProperties}>
      <span>
        <b>{art.title}</b>
        <i>{art.artist}</i>
        {art.year > 0 && <small>{art.year}</small>}
      </span>
    </span>
  )
}
