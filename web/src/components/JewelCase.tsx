import { motion } from 'motion/react'
import type { CSSProperties, ReactNode } from 'react'
import type { CaseArt, ObiArt } from '../packaging/caseArt'
import { Disc } from './Disc'
import { SpinePaper } from './SpinePaper'
import './jewelcase.css'

/** spine: edge-on, as the case stands on the shelf */
export type CaseView = 'spine' | 'closed' | 'open' | 'back'

interface Props {
  /** case height in px; width/depth follow the 142 × 125 × 10.4 mm jewel case */
  height: number
  view: CaseView
  /** printed parts, uploaded or generated (packaging/caseArt) */
  art: CaseArt
  title: string
  /** this disc is playing: it glows (a disc never turns inside its case) */
  playing: boolean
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
  art,
  title,
  playing,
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

  const vars = {
    '--W': `${W}px`,
    '--H': `${H}px`,
    '--D': `${D}px`,
    '--hinge': `${hinge}px`,
    '--mm': `${H / 125}px`,
    '--paper': `${art.spinePaper * 100}%`,
    '--paper-w': `${D * art.spinePaper}px`,
    '--case-bg': art.color,
    '--case-ink': art.ink,
  } as CSSProperties

  return (
    <div className="jc-stage" style={{ ...vars, width: W * 2, height: H * 1.12 }}>
      <motion.div className="jc" initial={false} animate={body} transition={spring} style={{ width: W, height: H }}>
        {/* back of the case: back insert */}
        <div className="jc-face jc-rear">
          <img className="jc-insert" src={art.back} alt="背面" draggable={false} />
          {art.obi && <ObiPart obi={art.obi} part="back" W={W} />}
          <div className="jc-glare" />
        </div>
        {/* edges: the back insert folds up into both spines (paper narrower than the case is thick) */}
        <div className="jc-edge jc-left">
          <SpinePaper art={art} className="jc-spine-paper" />
          {art.obi && <ObiPart obi={art.obi} part="spine" W={W} />}
          <div className="jc-edge-gloss" />
        </div>
        <div className="jc-edge jc-right">
          <SpinePaper art={art} side="right" className="jc-spine-paper" />
          <div className="jc-edge-gloss" />
        </div>
        <div className="jc-edge jc-top">
          <i className="jc-pin" />
        </div>
        <div className="jc-edge jc-bottom">
          <i className="jc-pin" />
        </div>
        {/* tray: back insert inside, the ring the disc sits in, the hub that grips it */}
        <div className="jc-face jc-tray">
          <img className="jc-tray-insert" src={art.backInside} alt="" draggable={false} />
          <div className="jc-tray-ribs" />
          <div className="jc-tray-ring" />
          <Disc
            art={art.disc}
            size="calc(var(--H) * 120 / 125)"
            className={'jc-disc' + (playing ? ' playing' : '')}
            onClick={open ? onDisc : undefined}
            label="播放这张专辑"
          />
          <div className="jc-tray-hub" />
        </div>
        {/* the hinge strip stays on the body; the lid's arms turn on its pins */}
        <div className="jc-face jc-hinge">
          <i className="jc-knuckle top" />
          <i className="jc-knuckle bottom" />
        </div>
        {/* lid */}
        <motion.div
          className="jc-lid"
          initial={false}
          animate={{ rotateY: open ? -178 : 0 }}
          transition={{ type: 'spring', stiffness: 70, damping: 15, mass: 1.1, delay: open ? 0.08 : 0 }}
          style={{ z: D / 2 }}
        >
          <div className="jc-arms" />
          <div className="jc-face jc-lid-front" onClick={onLid} role={onLid ? 'button' : undefined} aria-label="打开 / 合上">
            <div className="jc-cover">
              {art.cover ? <img src={art.cover} alt={title} draggable={false} /> : <div className="jc-cover-gen">{title}</div>}
            </div>
            <Tabs kind="recess" />
            {art.obi && <ObiPart obi={art.obi} part="front" W={W} />}
            <div className="jc-glare" />
          </div>
          <div className="jc-face jc-lid-in">
            <div className="jc-lid-in-paper">{inside}</div>
            <Tabs kind="tab" />
            <div className="jc-glare" />
          </div>
        </motion.div>
      </motion.div>
      <div className={'jc-shadow' + (open ? ' open' : '')} />
    </div>
  )
}

/** the four half-round tabs on the lid that hold the booklet (and the dents they leave in the front) */
function Tabs({ kind }: { kind: 'tab' | 'recess' }) {
  return (
    <div className={'jc-tabs ' + kind} aria-hidden="true">
      {['tl', 'tr', 'bl', 'br'].map((p) => (
        <i key={p} className={p} />
      ))}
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
        left: part === 'front' ? -(W - W / 1.136) : undefined, // the flap starts at the case edge, before the lid
        height: `${(obi.heightMm / 125) * 100}%`,
        backgroundImage: `url("${obi.url}")`,
        backgroundSize: `${(total / width) * 100}% 100%`,
        backgroundPosition: `${width === total ? 0 : (offset / (total - width)) * 100}% 0`,
      }}
    />
  )
}
