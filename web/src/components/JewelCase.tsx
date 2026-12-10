import { motion, useAnimate } from 'motion/react'
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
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
  /** the selected disc (0-based); multi-disc cases turn their trays to it */
  discIndex?: number
  /** the selected disc is playing: it glows (a disc never turns inside its case) */
  playing: boolean
  /** a disc currently lifted out of the tray (e.g. flying to the player bar) */
  hiddenDisc?: number | null
  /** first entrance: start flat so the shared-layout cover can land on it */
  entering?: boolean
  /** a visible disc was clicked */
  onDisc?: (index: number, el: HTMLDivElement) => void
  /** a tray corner was clicked: turn to this disc without playing it */
  onTurn?: (index: number) => void
  onLid?: () => void
  inside?: ReactNode
}

const spring = { type: 'spring', stiffness: 120, damping: 20, mass: 1 } as const

export function JewelCase({
  height: H,
  view,
  art,
  title,
  discIndex = 0,
  playing,
  hiddenDisc = null,
  entering,
  onDisc,
  onTurn,
  onLid,
  inside,
}: Props) {
  const W = H * 1.136
  const D = H * 0.083
  const hinge = W - H
  const open = view === 'open'

  // discs: one sits in the base tray; more go two to a flip tray (front and
  // back), an odd last one in the base. Page p shows disc 2p-1 on the turned
  // tray and disc 2p on the right.
  const n = Math.max(1, art.discs.length)
  const leaves = n > 1 ? Math.floor(n / 2) : 0
  const base = n === 1 ? 0 : n % 2 ? n - 1 : undefined
  // closing the lid turns every tray back first
  const page = open ? Math.ceil(Math.min(discIndex, n - 1) / 2) : 0
  const visible = (i: number) => (n === 1 ? i === 0 : i === 2 * page - 1 || i === 2 * page)
  const clickable = (i: number) => (open && onDisc && visible(i) ? (el: HTMLDivElement) => onDisc(i, el) : undefined)
  // like a book: the right-hand corners of the front tray turn to the next
  // discs, the left-hand corners of the turned tray turn back
  const next = open && onTurn && 2 * page + 1 < n ? () => onTurn(2 * page + 1) : undefined
  const prev = open && onTurn && page > 0 ? () => onTurn(2 * page - 2) : undefined

  // several pages at once turn one after another, so trays never pass
  // through each other
  const lastPage = useRef(page)
  const from = lastPage.current
  useEffect(() => {
    lastPage.current = page
  }, [page])
  const turnDelay = (i: number) => (page > from ? (i - from) * 0.42 : (from - 1 - i) * 0.42)

  // turning between front and back, the case lifts off the table
  const [lift, animateLift] = useAnimate<HTMLDivElement>()
  const wasBack = useRef(view === 'back')
  useEffect(() => {
    const isBack = view === 'back'
    if (isBack === wasBack.current) return
    wasBack.current = isBack
    if (view === 'spine' || reducedMotion()) return
    void animateLift(lift.current, { z: [0, H * 0.32, 0] }, { duration: 0.85, ease: 'easeInOut' })
  }, [view, H, animateLift, lift])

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
      <div ref={lift} className="jc-lift">
      <motion.div className={'jc' + (open ? ' obi-off' : '')} initial={false} animate={body} transition={spring} style={{ width: W, height: H }}>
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
        {/* base tray: back insert inside; holds the disc (or, in a multi-disc case, the odd last one) */}
        <div className="jc-face jc-tray">
          <img className="jc-tray-insert" src={art.backInside} alt="" draggable={false} />
          <div className="jc-tray-ribs" />
          {base !== undefined && (
            <DiscWell
              art={art.discs[base] ?? art.disc}
              index={base}
              selected={discIndex === base}
              playing={playing}
              hidden={hiddenDisc === base}
              onDisc={clickable(base)}
            />
          )}
        </div>
        {/* multi-disc: flip trays, a disc on each side, turned like pages */}
        {Array.from({ length: leaves }, (_, i) => (
          <Leaf key={i} index={i} turned={i < page} D={D} delay={turnDelay(i)}>
            <div className="jc-leaf-face front">
              <DiscWell
                art={art.discs[2 * i]}
                index={2 * i}
                selected={discIndex === 2 * i}
                playing={playing}
                hidden={hiddenDisc === 2 * i}
                onDisc={clickable(2 * i)}
              />
              {i === page && next && <Corners side="right" onTurn={next} />}
            </div>
            <div className="jc-leaf-face back">
              {2 * i + 1 < n && (
                <DiscWell
                  art={art.discs[2 * i + 1]}
                  index={2 * i + 1}
                  selected={discIndex === 2 * i + 1}
                  playing={playing}
                  hidden={hiddenDisc === 2 * i + 1}
                  onDisc={clickable(2 * i + 1)}
                />
              )}
              {i === page - 1 && prev && <Corners side="left" onTurn={prev} />}
            </div>
          </Leaf>
        ))}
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
          // with an OBI, the strip comes off first
          transition={{ type: 'spring', stiffness: 70, damping: 15, mass: 1.1, delay: open ? (art.obi ? 0.28 : 0.08) : 0 }}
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
      </div>
      <div className={'jc-shadow' + (open ? ' open' : '')} />
    </div>
  )
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** a flip tray: turns on its pin, lifting mid-turn and settling onto its layer */
function Leaf({ index, turned, D, delay, children }: { index: number; turned: boolean; D: number; delay: number; children: ReactNode }) {
  const [scope, animate] = useAnimate<HTMLDivElement>()
  const pose = (t: boolean) => ({ rotateY: t ? -164 : 0, z: t ? D * (0.12 + index * 0.1) : D * (0.12 - index * 0.1) })
  const first = useRef(true)
  useEffect(() => {
    const to = pose(turned)
    if (first.current || reducedMotion()) {
      first.current = false
      void animate(scope.current, to, { duration: 0 })
      return
    }
    const peak = Math.max(pose(true).z, pose(false).z) + D * 1.1
    void animate(
      scope.current,
      { rotateY: to.rotateY, z: [null, peak, to.z] },
      {
        rotateY: { type: 'spring', stiffness: 85, damping: 16, delay },
        z: { duration: 0.75, times: [0, 0.5, 1], ease: 'easeInOut', delay },
      },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turned])
  return (
    <div ref={scope} className="jc-leaf">
      {children}
    </div>
  )
}

/** invisible click areas in a tray's outer corners (no visual hint, like the real thing) */
function Corners({ side, onTurn }: { side: 'left' | 'right'; onTurn: () => void }) {
  return (
    <>
      {(['top', 'bottom'] as const).map((edge) => (
        <i
          key={edge}
          className={`jc-corner ${side} ${edge}`}
          aria-hidden="true"
          onClick={(e) => {
            e.stopPropagation()
            onTurn()
          }}
        />
      ))}
    </>
  )
}

/** a disc in its moulded well, gripped by the hub */
function DiscWell({
  art,
  selected,
  playing,
  hidden,
  onDisc,
}: {
  art: string
  index: number
  selected: boolean
  playing: boolean
  hidden?: boolean
  onDisc?: (el: HTMLDivElement) => void
}) {
  return (
    <>
      <div className="jc-tray-ring" />
      <Disc
        art={art}
        size="calc(var(--H) * 120 / 125)"
        className={'jc-disc' + (selected && playing ? ' playing' : '') + (hidden ? ' out' : '')}
        onClick={onDisc}
        label="播放这张光盘"
      />
      <div className="jc-tray-hub" />
    </>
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
