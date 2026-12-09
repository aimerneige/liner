import { motion } from 'motion/react'
import type { CSSProperties, ReactNode } from 'react'
import type { CaseArt, ObiArt } from '../packaging/caseArt'
import { Disc } from './Disc'
import './jewelcase.css'

/** spine: edge-on, as the case stands on the shelf */
export type CaseView = 'spine' | 'closed' | 'open' | 'back'

interface Props {
  /** case height in px; width/depth follow the 142 × 125 × 10.4 mm jewel case */
  height: number
  view: CaseView
  albumId: string
  /** printed parts, uploaded or generated (packaging/caseArt) */
  art: CaseArt
  title: string
  spinning: boolean
  /** first entrance: start flat so the shared-layout cover can land on it */
  entering?: boolean
  onDisc?: () => void
  onLid?: () => void
  inside?: ReactNode
}

const spring = { type: 'spring', stiffness: 120, damping: 20, mass: 1 } as const

export function JewelCase({
  height: H,
  view,
  albumId,
  art,
  title,
  spinning,
  entering,
  onDisc,
  onLid,
  inside,
}: Props) {
  const W = H * 1.136
  const D = H * 0.083
  const hinge = W - H
  const open = view === 'open'

  const body = entering
    ? { rotateX: 0, rotateY: 0, x: 0 }
    : view === 'spine'
      ? { rotateX: 0, rotateY: 90, x: 0 }
      : view === 'back'
      ? { rotateX: 6, rotateY: 180, x: 0 }
      : open
        ? { rotateX: 9, rotateY: 0, x: W / 2 }
        : { rotateX: 7, rotateY: -20, x: 0 }

  const vars = { '--W': `${W}px`, '--H': `${H}px`, '--D': `${D}px`, '--hinge': `${hinge}px`, '--case-bg': art.color, '--case-ink': art.ink } as CSSProperties

  return (
    <div className="jc-stage" style={{ ...vars, width: W * 2, height: H * 1.12 }}>
      <motion.div className="jc" initial={false} animate={body} transition={spring} style={{ width: W, height: H }}>
        {/* back of the case: back insert */}
        <div className="jc-face jc-rear">
          <img className="jc-insert" src={art.back} alt="背面" draggable={false} />
          {art.obi && <ObiPart obi={art.obi} part="back" W={W} />}
          <div className="jc-glare" />
        </div>
        {/* edges: the back insert folds up into both spines */}
        <div className="jc-edge jc-left">
          <img src={art.spine} alt="" draggable={false} />
          {art.obi && <ObiPart obi={art.obi} part="spine" W={W} />}
        </div>
        <div className="jc-edge jc-right">
          <img src={art.spineRight} alt="" draggable={false} />
        </div>
        <div className="jc-edge jc-top" />
        <div className="jc-edge jc-bottom" />
        {/* tray with the disc */}
        <div className="jc-face jc-tray">
          <img className="jc-tray-insert" src={art.backInside} alt="" draggable={false} />
          <div className="jc-tray-hinge" />
          <div className="jc-tray-well">
            <div className="jc-tray-teeth" />
            <Disc
              art={art.disc}
              size={H * 0.95}
              spinning={spinning}
              className={'jc-disc' + (spinning ? ' playing' : '')}
              onClick={open ? onDisc : undefined}
              label="播放这张专辑"
            />
          </div>
        </div>
        {/* lid */}
        <motion.div
          className="jc-lid"
          initial={false}
          animate={{ rotateY: open ? -172 : 0 }}
          transition={{ type: 'spring', stiffness: 70, damping: 15, mass: 1.1, delay: open ? 0.08 : 0 }}
          style={{ z: D / 2 }}
        >
          <div className="jc-face jc-lid-front" onClick={onLid} role={onLid ? 'button' : undefined} aria-label="打开 / 合上">
            <div className="jc-lid-hinge" />
            <motion.div className="jc-cover" layoutId={`cover-${albumId}`} transition={{ type: 'spring', stiffness: 160, damping: 24 }}>
              {art.cover ? <img src={art.cover} alt={title} draggable={false} /> : <div className="jc-cover-gen">{title}</div>}
            </motion.div>
            {art.obi && <ObiPart obi={art.obi} part="front" W={W} />}
            <div className="jc-glare" />
          </div>
          <div className="jc-face jc-lid-in">
            <div className="jc-lid-in-paper">{inside}</div>
            <div className="jc-glare" />
          </div>
        </motion.div>
      </motion.div>
      <div className={'jc-shadow' + (open ? ' open' : '')} />
    </div>
  )
}

/**
 * One panel of the OBI strip. The strip wraps the hinge edge: front flap on
 * the lid, the middle over the left spine, back flap on the rear. All three
 * show slices of the same unfolded image.
 */
function ObiPart({ obi, part, W }: { obi: ObiArt; part: 'front' | 'spine' | 'back'; W: number }) {
  const px = W / 142 // case width is 142 mm
  const total = obi.backMm + obi.depthMm + obi.frontMm
  const [offset, width] =
    part === 'back' ? [0, obi.backMm] : part === 'spine' ? [obi.backMm, obi.depthMm] : [obi.backMm + obi.depthMm, obi.frontMm]
  return (
    <div
      className={'jc-obi jc-obi-' + part}
      style={{
        width: part === 'spine' ? '100%' : width * px,
        height: `${(obi.heightMm / 125) * 100}%`,
        backgroundImage: `url("${obi.url}")`,
        backgroundSize: `${(total / width) * 100}% 100%`,
        backgroundPosition: `${width === total ? 0 : (offset / (total - width)) * 100}% 0`,
      }}
    />
  )
}
