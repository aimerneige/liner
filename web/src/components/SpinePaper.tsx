import { shelfCopy } from '../api/client'
import { SPINE_TYPE_MM } from '../packaging/album'
import type { CaseArt } from '../packaging/caseArt'
import { outerSpinePanel } from '../packaging/sheets'

/**
 * The spine fold of the back insert: the uploaded scan, or the artist and
 * title set vertically on what the print style has for a spine.
 */
export function SpinePaper({ art, side = 'left', className, shelf }: {
  art: Pick<CaseArt, 'hasPlasticShell' | 'blankPanels' | 'title' | 'year' | 'artist' | 'ink' | 'color' | 'spineUpload' | 'spineRightUpload' | 'spinePrint' | 'spineWidthMm'>
  side?: 'left' | 'right'
  className: string
  /** in the cabinet: only the small copy, once it scrolls into view */
  shelf?: boolean
}) {
  const panel = outerSpinePanel(art.hasPlasticShell, side)
  if (art.blankPanels.includes(panel)) return null
  const src = panel === 'spine' ? art.spineUpload : art.spineRightUpload
  if (src) {
    const copy = shelfCopy(src)
    // up close the shelf's copy shows until the scan itself has loaded
    return (
      <img
        className={className}
        data-mesh="spineInlay"
        loading={shelf ? 'lazy' : undefined}
        src={(shelf && copy) || src}
        style={!shelf && copy ? { background: `url("${copy}") 0 0 / 100% 100%` } : undefined}
        alt=""
        draggable={false}
      />
    )
  }
  return (
    <span
      className={className + ' spine-set'}
      data-mesh="spineInlay"
      data-print={art.spinePrint.style}
      data-wide={(art.spinePrint.style !== 'geometric' && art.spineWidthMm >= 14) || undefined}
      style={{
        background: art.spinePrint.ground ? `${art.color} url("${art.spinePrint.ground}") 0 0 / 100% 100%` : art.color,
        color: art.ink,
        fontSize: `calc(var(--mm) * ${SPINE_TYPE_MM})`,
      }}
    >
      <span>
        <b>{art.title}</b>
        <i>{art.artist}</i>
        {art.year > 0 && <small>{art.year}</small>}
      </span>
    </span>
  )
}
