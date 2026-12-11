import { motion, useAnimate } from 'motion/react'
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useT } from '../i18n'
import type { CaseArt, ObiArt } from '../packaging/caseArt'
import type { DiscFormat } from '../packaging/types'
import { Disc } from './Disc'
import { SpinePaper } from './SpinePaper'
import './jewelcase.css'

/** spine: edge-on on the shelf; free: 360° interactive orbit & zoom */
export type CaseView = 'spine' | 'closed' | 'open' | 'back' | 'free'

export interface OrbitState {
  rotX: number
  rotY: number
  zoom: number
}

export const DEFAULT_ORBIT: OrbitState = { rotX: 12, rotY: -28, zoom: 1 }

interface Props {
  /** case height in px; width and depth follow art.widthMm × art.heightMm × art.thicknessMm */
  height: number
  view: CaseView
  /** printed parts & physical geometry (packaging/caseArt) */
  art: CaseArt
  title: string
  /** the selected disc (0-based); multi-disc cases turn their trays to it */
  discIndex?: number
  /** the selected disc is playing: it glows (a disc never turns inside its case) */
  playing: boolean
  /** disc index(es) currently absent from the tray (in flight or loaded in the player) */
  hiddenDisc?: number | readonly number[] | null
  /** disc index currently in the player that can be returned by clicking its empty tray */
  returnableDisc?: number | null
  /** first entrance: start flat so the shared-layout cover can land on it */
  entering?: boolean
  /** in 'free' 360° mode, whether the case lid is opened */
  freeOpen?: boolean
  /** explicitly hide/remove the OBI strip even when closed */
  obiOff?: boolean
  /** controlled 360° orbit angles & zoom */
  orbit?: OrbitState
  /** turntable showcase spin in 'free' mode */
  autoRotate?: boolean
  /** allow pointer dragging on the stage to enter / adjust 360° orbit */
  allowDragOrbit?: boolean
  onOrbitChange?: (next: OrbitState, enteredFree?: boolean) => void
  /** a visible disc was clicked */
  onDisc?: (index: number, el: HTMLDivElement) => void
  /** an empty tray whose disc is in the player was clicked to put the disc back */
  onReturnDisc?: (index: number, el: HTMLElement) => void
  /** a tray corner was clicked: turn to this disc without playing it */
  onTurn?: (index: number) => void
  onLid?: () => void
  inside?: ReactNode
}

const spring = { type: 'spring', stiffness: 120, damping: 20, mass: 1 } as const
const fastSpring = { type: 'spring', stiffness: 420, damping: 36, mass: 0.6 } as const

function nearestAngle(current: number, targetMod: number): number {
  const delta = ((((targetMod - current) % 360) + 540) % 360) - 180
  return current + delta
}

function clamp(min: number, max: number, v: number): number {
  return Math.max(min, Math.min(max, v))
}

export function presetPose(view: Exclude<CaseView, 'free'>, W: number): { rotX: number; rotY: number; x: number } {
  if (view === 'spine') return { rotX: 0, rotY: 90, x: 0 }
  if (view === 'back') return { rotX: 6, rotY: 180, x: 0 }
  if (view === 'open') return { rotX: 9, rotY: 0, x: W / 2 }
  return { rotX: 7, rotY: -20, x: 0 }
}

export function JewelCase({
  height: H,
  view,
  art,
  title,
  discIndex = 0,
  playing,
  hiddenDisc = null,
  returnableDisc = null,
  entering,
  freeOpen = false,
  obiOff = false,
  orbit: controlledOrbit,
  autoRotate = false,
  allowDragOrbit = false,
  onOrbitChange,
  onDisc,
  onReturnDisc,
  onTurn,
  onLid,
  inside,
}: Props) {
  const t = useT()
  const mm = H / art.heightMm
  const W = H * (art.widthMm / art.heightMm)
  const D = Math.max(3, H * (art.thicknessMm / art.heightMm))
  const hinge = art.hasHinge ? W - H : 0
  const lidD = art.hasPlasticShell
    ? art.caseType === 'fatbox'
      ? Math.min(D * 0.22, 4.0 * mm)
      : art.caseType === 'slim'
        ? Math.min(D * 0.44, 2.4 * mm)
        : Math.min(D * 0.37, 3.8 * mm)
    : Math.max(1.2, 1.4 * mm)

  const isFree = view === 'free'
  const open = isFree ? freeOpen : view === 'open'
  const hideObi = open || obiOff

  const [internalOrbit, setInternalOrbit] = useState<OrbitState>(DEFAULT_ORBIT)
  const orbit = controlledOrbit ?? internalOrbit
  const orbitRef = useRef(orbit)
  orbitRef.current = orbit
  const cbRef = useRef(onOrbitChange)
  cbRef.current = onOrbitChange

  const [dragging, setDragging] = useState(false)
  const suppressedClick = useRef(false)
  const inertiaRaf = useRef<number | null>(null)
  const dragState = useRef<{
    id: number
    startX: number
    startY: number
    lastX: number
    lastY: number
    lastT: number
    velX: number
    velY: number
    moved: boolean
  } | null>(null)

  const setOrbit = (next: OrbitState, enteredFree = false) => {
    orbitRef.current = next
    if (!controlledOrbit) setInternalOrbit(next)
    cbRef.current?.(next, enteredFree)
  }

  // Keep continuous yaw angle so switching between preset views and 360° never unwinds multi-turn spins
  const lastYaw = useRef(-20)
  let targetRotX: number
  let targetRotY: number
  let targetX: number
  let targetScale = 1

  if (entering) {
    targetRotX = 0
    targetRotY = 0
    targetX = 0
  } else if (isFree) {
    targetRotX = orbit.rotX
    targetRotY = orbit.rotY
    const rad = (orbit.rotY * Math.PI) / 180
    targetX = open ? (W / 2) * Math.cos(rad) : 0
    targetScale = orbit.zoom
    lastYaw.current = orbit.rotY
  } else {
    const p = presetPose(view, W)
    targetRotX = p.rotX
    targetRotY = nearestAngle(lastYaw.current, p.rotY)
    targetX = p.x
    lastYaw.current = targetRotY
  }

  // Auto-rotate turntable in 360° mode when not actively dragging
  useEffect(() => {
    if (!isFree || !autoRotate || dragging) return
    let last = performance.now()
    let raf = 0
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const cur = orbitRef.current
      setOrbit({ ...cur, rotY: cur.rotY + dt * 26 })
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFree, autoRotate, dragging])

  useEffect(() => {
    return () => {
      if (inertiaRaf.current !== null) cancelAnimationFrame(inertiaRaf.current)
    }
  }, [])

  const stageRef = useRef<HTMLDivElement>(null)
  const canInteractiveOrbit = isFree || allowDragOrbit

  useEffect(() => {
    const el = stageRef.current
    if (!el || !isFree) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const cur = orbitRef.current
      const factor = Math.exp(-e.deltaY * 0.0014)
      const zoom = Math.round(clamp(0.65, 2.4, cur.zoom * factor) * 1000) / 1000
      if (zoom !== cur.zoom) setOrbit({ ...cur, zoom })
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFree])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canInteractiveOrbit || (e.pointerType === 'mouse' && e.button !== 0)) return
    if (inertiaRaf.current !== null) {
      cancelAnimationFrame(inertiaRaf.current)
      inertiaRaf.current = null
    }
    dragState.current = {
      id: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastT: performance.now(),
      velX: 0,
      velY: 0,
      moved: false,
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragState.current
    if (!st || st.id !== e.pointerId) return
    const totalDx = e.clientX - st.startX
    const totalDy = e.clientY - st.startY
    if (!st.moved) {
      if (Math.hypot(totalDx, totalDy) < 5) return
      st.moved = true
      suppressedClick.current = true
      setDragging(true)
      try {
        e.currentTarget.setPointerCapture(e.pointerId)
      } catch {
        /* synthetic event */
      }
      if (!isFree) {
        // Seed orbit from the current preset view's exact pose so entering 360° is seamless
        const seed: OrbitState = {
          rotX: targetRotX,
          rotY: targetRotY,
          zoom: 1,
        }
        setOrbit(seed, true)
      }
    }
    const now = performance.now()
    const dt = Math.max(0.004, (now - st.lastT) / 1000)
    const dx = e.clientX - st.lastX
    const dy = e.clientY - st.lastY
    st.lastX = e.clientX
    st.lastY = e.clientY
    st.lastT = now

    const dRotY = dx * 0.62
    const dRotX = -dy * 0.52
    st.velY = st.velY * 0.4 + (dRotY / dt) * 0.6
    st.velX = st.velX * 0.4 + (dRotX / dt) * 0.6

    const cur = orbitRef.current
    setOrbit({
      ...cur,
      rotY: cur.rotY + dRotY,
      rotX: clamp(-82, 82, cur.rotX + dRotX),
    })
  }

  const finishPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragState.current
    if (!st || st.id !== e.pointerId) return
    dragState.current = null
    if (!st.moved) return
    setDragging(false)
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    window.setTimeout(() => {
      suppressedClick.current = false
    }, 40)

    // Coast gently with rotational momentum
    let vx = clamp(-420, 420, st.velX)
    let vy = clamp(-560, 560, st.velY)
    if (Math.hypot(vx, vy) < 18 || reducedMotion()) return
    let last = performance.now()
    const coast = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const decay = Math.exp(-dt * 5.2)
      vx *= decay
      vy *= decay
      if (Math.hypot(vx, vy) < 6) {
        inertiaRaf.current = null
        return
      }
      const cur = orbitRef.current
      setOrbit({
        ...cur,
        rotY: cur.rotY + vy * dt,
        rotX: clamp(-82, 82, cur.rotX + vx * dt),
      })
      inertiaRaf.current = requestAnimationFrame(coast)
    }
    inertiaRaf.current = requestAnimationFrame(coast)
  }

  // discs: one sits in the base tray; more go two to a flip tray (front and
  // back), an odd last one in the base. Page p shows disc 2p-1 on the turned
  // tray and disc 2p on the right.
  const n = Math.max(1, art.discs.length)
  const leaves = n > 1 ? Math.floor(n / 2) : 0
  const base = n === 1 ? 0 : n % 2 ? n - 1 : undefined
  // closing the lid turns every tray back first
  const page = open ? Math.ceil(Math.min(discIndex, n - 1) / 2) : 0
  const isHidden = (i: number) => (Array.isArray(hiddenDisc) ? hiddenDisc.includes(i) : hiddenDisc === i)
  const visible = (i: number) => (n === 1 ? i === 0 : i === 2 * page - 1 || i === 2 * page)
  const clickable = (i: number) => (open && onDisc && visible(i) && !isHidden(i) ? (el: HTMLDivElement) => onDisc(i, el) : undefined)
  const returnable = (i: number) =>
    open && onReturnDisc && visible(i) && isHidden(i) && returnableDisc === i
      ? (el: HTMLElement) => onReturnDisc(i, el)
      : undefined
  const next = open && onTurn && 2 * page + 1 < n ? () => onTurn(2 * page + 1) : undefined
  const prev = open && onTurn && page > 0 ? () => onTurn(2 * page - 2) : undefined

  const lastPage = useRef(page)
  const from = lastPage.current
  useEffect(() => {
    lastPage.current = page
  }, [page])
  const turnDelay = (i: number) => (page > from ? (i - from) * 0.42 : (from - 1 - i) * 0.42)

  // turning between front and back preset views, the case lifts off the table
  const [lift, animateLift] = useAnimate<HTMLDivElement>()
  const wasBack = useRef(view === 'back')
  useEffect(() => {
    const isBack = view === 'back'
    if (isBack === wasBack.current) return
    wasBack.current = isBack
    if (view === 'spine' || isFree || reducedMotion()) return
    void animateLift(lift.current, { z: [0, H * 0.32, 0] }, { duration: 0.85, ease: 'easeInOut' })
  }, [view, isFree, H, animateLift, lift])

  const body = {
    rotateX: targetRotX,
    rotateY: targetRotY,
    x: targetX,
    scale: targetScale,
  }

  // Dynamic light response: glare & disc diffraction shift smoothly as the case turns
  const normY = ((((targetRotY % 360) + 540) % 360) - 180)
  const lightDeg = Math.round((targetRotY * 0.85 + targetRotX * 0.5) * 10) / 10
  const glareShift = Math.round(clamp(-42, 42, normY * 0.45 - targetRotX * 0.35) * 10) / 10

  const vars = {
    '--W': `${W}px`,
    '--H': `${H}px`,
    '--D': `${D}px`,
    '--lid-d': `${lidD}px`,
    '--hinge': `${hinge}px`,
    '--mm': `${mm}px`,
    '--paper': `${art.spinePaper * 100}%`,
    '--paper-w': `${D * art.spinePaper}px`,
    '--case-bg': art.color,
    '--case-ink': art.ink,
    '--light-deg': `${lightDeg}deg`,
    '--glare-shift': `${glareShift}%`,
  } as CSSProperties

  const isSleeve = art.caseType === 'sleeve'
  const isDigipak = art.caseType === 'digipak'
  const isFatbox = art.caseType === 'fatbox'

  return (
    <div
      ref={stageRef}
      className={
        'jc-stage' +
        (canInteractiveOrbit ? ' interactive' : '') +
        (isFree ? ' is-free' : '') +
        (dragging ? ' is-dragging' : '')
      }
      style={{ ...vars, width: W * 2, height: H * 1.14 }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      onClickCapture={(e) => {
        if (suppressedClick.current) {
          e.stopPropagation()
          e.preventDefault()
        }
      }}
    >
      <div ref={lift} className="jc-lift">
        <motion.div
          data-case-type={art.caseType}
          data-tray-finish={art.trayFinish}
          className={'jc' + (hideObi ? ' obi-off' : '') + (open ? ' is-open' : '')}
          initial={false}
          animate={body}
          transition={dragging || (isFree && autoRotate) ? { duration: 0 } : isFree ? fastSpring : spring}
          style={{ width: W, height: H }}
        >
          {/* back of the case: back insert / printed cardboard back */}
          <div className="jc-face jc-rear">
            <img className="jc-insert" src={art.back} alt={t('packaging.views.back')} draggable={false} />
            {art.hasPlasticShell && <div className="jc-rear-creases" aria-hidden="true" />}
            {art.hasHinge && <div className="jc-rear-slots" aria-hidden="true" />}
            {art.obi && <ObiPart obi={art.obi} part="back" mm={mm} />}
            <div className="jc-glare" />
          </div>

          {/* 4 outer edges: left spine, right opening edge (with thumb notch), top & bottom (with hinge pins & mould seam) */}
          <div className="jc-edge jc-left">
            <SpinePaper art={art} className="jc-spine-paper" />
            {art.hasPlasticShell && <div className="jc-edge-seam left" aria-hidden="true" />}
            {art.obi && <ObiPart obi={art.obi} part="spine" mm={mm} />}
            <div className="jc-edge-gloss" />
          </div>
          <div className="jc-edge jc-right">
            {!isDigipak && !isSleeve && <SpinePaper art={art} side="right" className="jc-spine-paper" />}
            {isDigipak && <div className="jc-digipak-sandwich" aria-hidden="true" />}
            {isSleeve && <div className="jc-sleeve-mouth" aria-hidden="true" />}
            {art.hasPlasticShell && (
              <>
                <div className="jc-edge-seam right" aria-hidden="true" />
                <i className="jc-thumb-notch" aria-hidden="true" />
              </>
            )}
            <div className="jc-edge-gloss" />
          </div>
          <div className="jc-edge jc-top">
            {art.hasPlasticShell && <div className="jc-edge-long-seam" aria-hidden="true" />}
            {art.hasHinge && <i className="jc-pin" />}
            {isFatbox && <i className="jc-pin rear" />}
          </div>
          <div className="jc-edge jc-bottom">
            {art.hasPlasticShell && <div className="jc-edge-long-seam" aria-hidden="true" />}
            {art.hasHinge && <i className="jc-pin" />}
            {isFatbox && <i className="jc-pin rear" />}
          </div>

          {/* front OBI sash sits outside both hinge and lid so plastic ribs never draw over the paper */}
          {art.obi && <ObiPart obi={art.obi} part="front" mm={mm} />}

          {/* base tray: back insert inside; holds the disc (or, in a multi-disc case, the odd last one) */}
          <div className="jc-face jc-tray">
            {(art.trayFinish === 'clear' || isDigipak || isSleeve) && (
              <img className="jc-tray-insert" src={art.backInside} alt="" draggable={false} />
            )}
            {isDigipak && <div className="jc-digipak-tray-mount" aria-hidden="true" />}
            {isSleeve && <div className="jc-sleeve-pocket" aria-hidden="true" />}
            {art.hasHinge && (
              <div className="jc-tray-ribs" aria-hidden="true">
                {art.trayFinish !== 'clear' && (
                  <>
                    <i className="jc-cd-plaque top">COMPACT DISC</i>
                    <i className="jc-cd-plaque bottom">DIGITAL AUDIO</i>
                  </>
                )}
              </div>
            )}
            {base !== undefined && (
              <DiscWell
                art={art.discs[base] ?? art.disc}
                format={art.discFormats[base]}
                index={base}
                selected={discIndex === base}
                playing={playing}
                hidden={isHidden(base)}
                sleeve={isSleeve}
                onDisc={clickable(base)}
                onReturn={returnable(base)}
              />
            )}
          </div>

          {/* multi-disc: flip trays, a disc on each side, turned like pages */}
          {Array.from({ length: leaves }, (_, i) => (
            <Leaf key={i} index={i} turned={i < page} D={D} delay={turnDelay(i)}>
              <div className="jc-leaf-face front">
                <DiscWell
                  art={art.discs[2 * i]}
                  format={art.discFormats[2 * i]}
                  index={2 * i}
                  selected={discIndex === 2 * i}
                  playing={playing}
                  hidden={isHidden(2 * i)}
                  sleeve={isSleeve}
                  onDisc={clickable(2 * i)}
                  onReturn={returnable(2 * i)}
                />
                {i === page && next && <Corners side="right" onTurn={next} />}
              </div>
              <div className="jc-leaf-face back">
                {2 * i + 1 < n && (
                  <DiscWell
                    art={art.discs[2 * i + 1]}
                    format={art.discFormats[2 * i + 1]}
                    index={2 * i + 1}
                    selected={discIndex === 2 * i + 1}
                    playing={playing}
                    hidden={isHidden(2 * i + 1)}
                    sleeve={isSleeve}
                    onDisc={clickable(2 * i + 1)}
                    onReturn={returnable(2 * i + 1)}
                  />
                )}
                {i === page - 1 && prev && <Corners side="left" onTurn={prev} />}
              </div>
            </Leaf>
          ))}

          {/* the hinge strip stays on the body on plastic jewel/slim/fatbox cases */}
          {art.hasHinge && (
            <div className="jc-face jc-hinge">
              <i className="jc-knuckle top" />
              <i className="jc-knuckle bottom" />
            </div>
          )}

          {/* lid / front gatefold cover */}
          <motion.div
            className="jc-lid"
            initial={false}
            animate={{ rotateY: open ? (art.hasPlasticShell ? -178 : -174) : 0 }}
            // with an attached OBI, the strip slides off first
            transition={{ type: 'spring', stiffness: 70, damping: 15, mass: 1.1, delay: open ? (art.obi && !obiOff ? 0.26 : 0.06) : 0 }}
            style={{ z: D / 2 }}
          >
            {art.hasHinge && <div className="jc-arms" />}
            {art.hasPlasticShell && (
              <>
                <div className="jc-lid-flange top" aria-hidden="true" />
                <div className="jc-lid-flange bottom" aria-hidden="true" />
                <div className="jc-lid-flange right" aria-hidden="true">
                  <i className="jc-lid-pull" />
                </div>
              </>
            )}
            <div className="jc-face jc-lid-front" onClick={onLid} role={onLid ? 'button' : undefined} aria-label={t('packaging.caseActions.toggleLid')}>
              <div className="jc-cover">
                {art.cover ? <img src={art.cover} alt={title} draggable={false} /> : <div className="jc-cover-gen">{title}</div>}
              </div>
              {!art.hasPlasticShell && <div className="jc-cardboard-crease" aria-hidden="true" />}
              {art.hasPlasticShell && <Tabs kind="recess" />}
              <div className="jc-glare" />
            </div>
            <div className="jc-face jc-lid-in">
              <div className="jc-lid-in-paper">{inside}</div>
              {isDigipak && <div className="jc-digipak-pocket" aria-hidden="true" />}
              {art.hasPlasticShell && (
                <>
                  <Tabs kind="tab" />
                  <div className="jc-side-stops" aria-hidden="true">
                    <i className="top" />
                    <i className="bottom" />
                  </div>
                </>
              )}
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

/** a disc in its moulded well (with finger grip scoops & 12-tooth rosette hub, or paper sleeve pocket) */
function DiscWell({
  art,
  format,
  index,
  selected,
  playing,
  hidden,
  sleeve,
  onDisc,
  onReturn,
}: {
  art: string
  format?: DiscFormat
  index: number
  selected: boolean
  playing: boolean
  hidden?: boolean
  sleeve?: boolean
  onDisc?: (el: HTMLDivElement) => void
  onReturn?: (el: HTMLElement) => void
}) {
  const t = useT()
  return (
    <>
      {!sleeve && (
        <div className="jc-tray-ring" aria-hidden="true">
          <i className="jc-finger-scoop left" />
          <i className="jc-finger-scoop right" />
        </div>
      )}
      {sleeve && <div className="jc-sleeve-liner" aria-hidden="true" />}
      <Disc
        art={art}
        format={format}
        dataIndex={index}
        size="calc(var(--H) * 120 / 125)"
        className={'jc-disc' + (selected && playing ? ' playing' : '') + (hidden ? ' out' : '')}
        onClick={hidden ? undefined : onDisc}
        label={t('library.album.playDisc')}
      />
      {!sleeve && <RosetteHub />}
      {hidden && onReturn && (
        <button
          type="button"
          className="jc-tray-return"
          aria-label={t('packaging.caseActions.returnDisc')}
          title={t('packaging.caseActions.returnDiscTitle')}
          onClick={(e) => {
            e.stopPropagation()
            onReturn(e.currentTarget)
          }}
        >
          <span className="jc-tray-return-hint">{t('packaging.caseActions.returnDisc')}</span>
        </button>
      )}
    </>
  )
}

/** Precision 12-tooth injection-moulded spindle rosette gripping the 15 mm center hole */
function RosetteHub() {
  const uid = useId()
  const teeth = Array.from({ length: 12 }, (_, i) => i * 30)
  return (
    <div className="jc-tray-hub" aria-hidden="true">
      <svg viewBox="0 0 100 100" className="jc-rosette-svg">
        <defs>
          <radialGradient id={`${uid}-cap`} cx="36%" cy="30%" r="68%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.82)" />
            <stop offset="55%" stopColor="rgba(195,208,202,0.58)" />
            <stop offset="100%" stopColor="rgba(96,112,106,0.68)" />
          </radialGradient>
        </defs>
        <circle cx="50" cy="50" r="48" fill="rgba(12, 15, 18, 0.62)" stroke="rgba(235, 244, 238, 0.45)" strokeWidth="2.2" />
        <circle cx="50" cy="50" r="42.5" fill="none" stroke="rgba(120, 140, 132, 0.36)" strokeWidth="1.5" />
        {teeth.map((deg) => (
          <g key={deg} transform={`rotate(${deg} 50 50)`}>
            <path
              d="M46.3 7.5 L53.7 7.5 L52.3 31.5 L47.7 31.5 Z"
              rx="1.5"
              fill="rgba(226, 236, 231, 0.78)"
              stroke="rgba(70, 86, 80, 0.55)"
              strokeWidth="0.9"
            />
          </g>
        ))}
        <circle cx="50" cy="50" r="20.5" fill={`url(#${uid}-cap)`} stroke="rgba(75, 92, 86, 0.62)" strokeWidth="1.6" />
        <circle cx="50" cy="50" r="14" fill="none" stroke="rgba(255, 255, 255, 0.45)" strokeWidth="1" />
      </svg>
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
 * One panel of the OBI strip. The strip wraps outside the hinge edge: front flap
 * over the hinge + lid, middle panel over the left spine, back flap over the rear.
 * All three show contiguous slices of the unfolded OBI artwork.
 */
function ObiPart({ obi, part, mm }: { obi: ObiArt; part: 'front' | 'spine' | 'back'; mm: number }) {
  const total = obi.backMm + obi.depthMm + obi.frontMm
  const [offset, width] =
    part === 'back' ? [0, obi.backMm] : part === 'spine' ? [obi.backMm, obi.depthMm] : [obi.backMm + obi.depthMm, obi.frontMm]
  return (
    <div
      className={'jc-obi jc-obi-' + part}
      style={{
        width: part === 'spine' ? '100%' : width * mm,
        height: `${(obi.heightMm / 125) * 100}%`,
        backgroundImage: `url("${obi.url}")`,
        backgroundSize: `${(total / Math.max(0.1, width)) * 100}% 100%`,
        backgroundPosition: `${width >= total ? 0 : (offset / (total - width)) * 100}% 0`,
      }}
    />
  )
}
