import { motion, useAnimate } from 'motion/react'
import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type ReactNode, type ComponentProps, type ComponentType } from 'react'
import { DISPLAY_COPY, shelfCopy, sized } from '../api/client'
import { useT } from '../i18n'
import {
  BOOKLET_TAB_DIAMETER_MM, BOOKLET_TAB_OFFSET_MM, getCaseSpec, hingePin, LID_CLEARANCE_MM, LID_WALL_MM, lidProfile, trayProfile, TRAY_SPINE_MM,
} from '../packaging/album'
import type { CaseArt, ObiArt } from '../packaging/caseArt'
import { layeredBackground, panelBackground } from '../packaging/sheets'
import type { DiscArtwork, DiscFormat } from '../packaging/types'
import { BookletTabs } from './BookletTabs'
import { Disc } from './Disc'
import { FlipTray } from './FlipTray'
import HingeSeat, { BEVEL_RUN_MM } from './HingeSeat'
import { SpinePaper } from './SpinePaper'
import { CenterHub, HubSeat, TrayRim, WellWall } from './TrayMoulding'
import { TraySpine } from './TraySpine'
import './jewelcase.css'

// Load Three.js only for cases with a moulded lid. A case without the flanges is
// better than none, should they fail to load.
const LidFlanges = lazy<ComponentType<ComponentProps<typeof import('./LidFlanges').default>>>(() =>
  import('./LidFlanges').catch(() => ({ default: () => null })),
)

/** spine: edge-on on the shelf; front / rear: closed, that side square to the viewer; free: 360° interactive orbit & zoom */
export type CaseView = 'spine' | 'front' | 'rear' | 'closed' | 'open' | 'back' | 'free'

export interface OrbitState {
  rotX: number
  rotY: number
  /** turn of the case in the plane of its cover, clockwise seen from the front */
  roll: number
  zoom: number
  /** how far what is zoomed in on has been moved, in px */
  x?: number
  y?: number
}

export const DEFAULT_ORBIT: OrbitState = { rotX: 12, rotY: -28, roll: 0, zoom: 1 }

export const MIN_ZOOM = 0.65
/** Large enough for every pixel of a 4K scan; where a finger cannot move the view, as much as fits. */
export const MAX_ZOOM = typeof window.matchMedia === 'function' && window.matchMedia('(hover: none)').matches ? 2.4 : 6

/** Zooms, keeping the point at (x, y) px from the middle where it is. */
export function zoomTo(o: OrbitState, to: number, x = 0, y = 0): OrbitState {
  const zoom = Math.round(clamp(MIN_ZOOM, MAX_ZOOM, to) * 1000) / 1000
  const by = zoom / o.zoom
  return { ...o, zoom, x: x - (x - (o.x ?? 0)) * by, y: y - (y - (o.y ?? 0)) * by }
}

/**
 * Turn the case a quarter in its own plane, to read a cover printed sideways.
 * "Clockwise" is as seen on screen, so it flips when the back faces the viewer.
 */
export function rollOrbit(o: OrbitState, direction: 'cw' | 'ccw'): OrbitState {
  const facing = Math.cos((o.rotY * Math.PI) / 180) >= 0 ? 1 : -1
  return { ...o, roll: o.roll + (direction === 'cw' ? 90 : -90) * facing }
}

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
  /** Frame one face more tightly than an open spread when the stage has room. */
  faceZoom?: number
  /** Vertical space available above the cabinet controls. */
  frameHeight?: number
  /** in 'free' 360° mode, whether the case lid is opened */
  freeOpen?: boolean
  /** explicitly hide/remove the OBI strip even when closed */
  obiOff?: boolean
  /** take the paper outer case off even when closed */
  slipcaseOff?: boolean
  /** controlled 360° orbit angles & zoom */
  orbit?: OrbitState
  /** turntable showcase spin in 'free' mode */
  autoRotate?: boolean
  /** allow pointer dragging on the stage to enter / adjust 360° orbit */
  allowDragOrbit?: boolean
  /** drawn with all the pixels it has on screen, for a case that is looked at closely */
  crisp?: boolean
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

/** how long the outer case takes to slide clear; the lid never moves before */
const SLIP_OFF_S = 0.6
/** the same for an OBI, a little longer than its transition in jewelcase.css */
const OBI_OFF_S = 0.4
/** a lid this close to shut (degrees) no longer passes through paper put around the case */
const LID_SHUT_DEG = 3
const spring = { type: 'spring', stiffness: 120, damping: 20, mass: 1 } as const
const fastSpring = { type: 'spring', stiffness: 420, damping: 36, mass: 0.6 } as const

function nearestAngle(current: number, targetMod: number): number {
  const delta = ((((targetMod - current) % 360) + 540) % 360) - 180
  return current + delta
}

function clamp(min: number, max: number, v: number): number {
  return Math.max(min, Math.min(max, v))
}

/** `turned`: with a reversed OBI the case stands on the shelf with its opening edge, and the strip, facing out. */
export function presetPose(view: Exclude<CaseView, 'free'>, turned = false) {
  if (view === 'spine') return { rotX: 0, rotY: turned ? -90 : 90 }
  if (view === 'front') return { rotX: 0, rotY: 0 }
  if (view === 'rear') return { rotX: 0, rotY: 180 }
  if (view === 'back') return { rotX: 6, rotY: 180 }
  if (view === 'open') return { rotX: 9, rotY: 0 }
  return { rotX: 7, rotY: -20 }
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
  faceZoom = 1,
  frameHeight = Infinity,
  freeOpen = false,
  obiOff = false,
  slipcaseOff = false,
  orbit: controlledOrbit,
  autoRotate = false,
  allowDragOrbit = false,
  crisp = false,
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
  const hingeWidth = art.hasHinge ? TRAY_SPINE_MM * mm : 0
  const { flangeMm, rimMm, slotMm, tabMm } = lidProfile(D / mm)
  // Keep the shared axis independent of changes to the moulded lip.
  const pin = hingePin(D / mm)
  const pinDepth = pin.depthMm * mm
  const baseInsetMm = art.hasPlasticShell ? LID_WALL_MM + LID_CLEARANCE_MM : 0
  // the back card is a little narrower than the case
  const foldInsetMm = art.hasPlasticShell ? (art.widthMm - getCaseSpec(art).backAspect[0]) / 2 : 0
  // The rails of the base stay clear of everything held in the lid.
  const insertDepth = art.hasPlasticShell ? (rimMm + slotMm + tabMm + .1) * mm : 0

  const isFree = view === 'free'
  const open = isFree ? freeOpen : view === 'open'
  const hingePivotOffset = art.hasHinge ? pin.xMm * mm : 0
  // Paper goes back around the case only once the lid is down.
  const lidAngle = useRef(open ? 180 : 0)
  const [lidShut, setLidShut] = useState(!open)
  useEffect(() => {
    if (open) setLidShut(false)
    else if (lidAngle.current < LID_SHUT_DEG) setLidShut(true)
  }, [open])
  const hideObi = open || obiOff || !lidShut
  const hideSlipcase = open || slipcaseOff || !lidShut
  const slipOn = !!art.slipcase && !open && !slipcaseOff
  // an OBI goes around the outermost case
  const caseObi = art.slipcase ? undefined : art.obi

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
    /** moves the view rather than turning the case */
    pan: boolean
  } | null>(null)

  const setOrbit = (next: OrbitState, enteredFree = false) => {
    orbitRef.current = next
    if (!controlledOrbit) setInternalOrbit(next)
    cbRef.current?.(next, enteredFree)
  }

  // Keep continuous yaw angle so switching between preset views and 360° never unwinds multi-turn spins
  const lastYaw = useRef(-20)
  const lastRoll = useRef(0)
  let targetRotX: number
  let targetRotY: number
  const targetRoll = nearestAngle(lastRoll.current, isFree && !entering ? orbit.roll : 0)
  lastRoll.current = targetRoll
  let targetX: number
  let targetScale = 1
  let targetY = 0
  let targetZ = 0

  if (entering) {
    targetRotX = 0
    targetRotY = 0
    targetX = 0
  } else if (isFree) {
    targetRotX = orbit.rotX
    targetRotY = nearestAngle(lastYaw.current, orbit.rotY)
    const rad = (orbit.rotY * Math.PI) / 180
    // Orbit around the centre of the spread, including its depth and vertical offset.
    const tilt = orbit.rotX * Math.PI / 180
    // Fit the actual vertical projection of the rotated box, not its largest
    // possible diagonal. Zooming is relative to this framing.
    const span = open ? 2 * (W - hingePivotOffset) : W
    const roll = (orbit.roll * Math.PI) / 180
    const [rollCos, rollSin] = [Math.cos(roll), Math.sin(roll)]
    const across = span * Math.abs(rollCos) + H * Math.abs(rollSin)
    const upright = span * Math.abs(rollSin) + H * Math.abs(rollCos)
    const depth = across * Math.abs(Math.sin(rad)) + D * Math.abs(Math.cos(rad))
    const projected = upright * Math.abs(Math.cos(tilt)) + depth * Math.abs(Math.sin(tilt))
    const fit = frameHeight / (projected * 1.1)
    targetScale = Math.min(open ? 1 : faceZoom, fit)
    const offset = open ? (W / 2 - hingePivotOffset) * targetScale : 0
    const [ox, oy] = [offset * rollCos, offset * rollSin]
    targetX = ox * Math.cos(rad)
    targetY = oy * Math.cos(tilt) + ox * Math.sin(rad) * Math.sin(tilt)
    targetZ = oy * Math.sin(tilt) - ox * Math.sin(rad) * Math.cos(tilt)
    lastYaw.current = targetRotY
  } else {
    const p = presetPose(view, art.obi?.reversed)
    targetRotX = p.rotX
    targetRotY = nearestAngle(lastYaw.current, p.rotY)
    targetX = open ? W / 2 - hingePivotOffset : 0
    if (view === 'front' || view === 'rear' || view === 'closed' || view === 'back') targetScale = faceZoom
    lastYaw.current = targetRotY
  }

  // Zooming brings the finished view closer, like a lens: the perspective stays
  // as it is, and a large case cannot reach behind the viewer.
  const camera = { zoom: 1, x: 0, y: 0 }
  /** keeps a case that is zoomed in on from being moved out of sight */
  const inSight = (o: OrbitState): OrbitState => {
    const room = Math.max(0, o.zoom - 1) * 0.55 * targetScale
    const [x, y] = [room * (open ? 2 * W : W), room * H]
    return { ...o, x: clamp(-x, x, o.x ?? 0), y: clamp(-y, y, o.y ?? 0) }
  }
  if (isFree && !entering) {
    const { zoom, x = 0, y = 0 } = inSight(orbit)
    Object.assign(camera, { zoom, x, y })
  }
  const enlarge = useCrispness(crisp ? targetScale * camera.zoom : 0, dragging || (isFree && autoRotate))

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
  }, [isFree, autoRotate])

  const stageRef = useRef<HTMLDivElement>(null)
  const inSightRef = useRef(inSight)
  inSightRef.current = inSight
  const canInteractiveOrbit = isFree || allowDragOrbit

  useEffect(() => {
    const el = stageRef.current
    if (!el || !isFree) return
    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      const cur = inSightRef.current(orbitRef.current)
      const box = el.getBoundingClientRect()
      const next = zoomTo(cur, cur.zoom * Math.exp(-e.deltaY * 0.0014), e.clientX - box.left - box.width / 2, e.clientY - box.top - box.height / 2)
      if (next.zoom !== cur.zoom) setOrbit(inSightRef.current(next))
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFree])

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const pan = isFree && e.pointerType === 'mouse' && (e.button === 2 || (e.button === 0 && e.shiftKey))
    if (!canInteractiveOrbit || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0 && !pan)) return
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
      pan,
    }
  }

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragState.current
    if (!st || st.id !== e.pointerId) {
      if (canInteractiveOrbit && !isFree && e.pointerType === 'mouse' && !e.buttons && !reducedMotion()) {
        const box = e.currentTarget.getBoundingClientRect()
        const x = (e.clientX - box.left) / box.width - .5
        const y = (e.clientY - box.top) / box.height - .5
        e.currentTarget.style.setProperty('--observer', (x * 34 - y * 12).toFixed(1) + '%')
      }
      return
    }
    const totalDx = e.clientX - st.startX
    const totalDy = e.clientY - st.startY
    if (!st.moved) {
      if (Math.hypot(totalDx, totalDy) < 5) return
      st.moved = true
      e.currentTarget.style.removeProperty('--observer')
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
          roll: 0,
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
    if (st.pan) {
      const cur = inSight(orbitRef.current)
      return setOrbit(inSight({ ...cur, x: (cur.x ?? 0) + dx, y: (cur.y ?? 0) + dy }))
    }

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

    // A deliberate pause before releasing the case should hold that angle.
    if (e.type !== 'pointerup' || performance.now() - st.lastT > 90 || autoRotate || st.pan) return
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
  const discCount = Math.max(1, art.discLabels.length)
  const flipTrayCount = discCount > 1 ? Math.floor(discCount / 2) : 0
  const baseDiscIndex = discCount === 1 ? 0 : discCount % 2 ? discCount - 1 : undefined
  const trays = trayProfile(D / mm, flipTrayCount, baseDiscIndex !== undefined, !art.hasHinge)
  // closing the lid turns every tray back first
  const page = open ? Math.ceil(Math.min(discIndex, discCount - 1) / 2) : 0
  const isHidden = (i: number) => (Array.isArray(hiddenDisc) ? hiddenDisc.includes(i) : hiddenDisc === i)
  const visible = (i: number) => (discCount === 1 ? i === 0 : i === 2 * page - 1 || i === 2 * page)
  const clickable = (i: number) => (open && onDisc && visible(i) && !isHidden(i) ? (el: HTMLDivElement) => onDisc(i, el) : undefined)
  const returnable = (i: number) =>
    open && onReturnDisc && visible(i) && isHidden(i) && returnableDisc === i
      ? (el: HTMLElement) => onReturnDisc(i, el)
      : undefined
  const next = open && onTurn && 2 * page + 1 < discCount ? () => onTurn(2 * page + 1) : undefined
  const prev = open && onTurn && page > 0 ? () => onTurn(2 * page - 2) : undefined

  const previous = useRef({ page, open, slipOn })
  const slipGoneAt = useRef(-Infinity)
  const { page: from, open: wasOpen, slipOn: hadSlip } = previous.current
  useEffect(() => {
    if (previous.current.slipOn && !slipOn) slipGoneAt.current = performance.now()
    previous.current = { page, open, slipOn }
  }, [page, open, slipOn])
  // Taking the outer case off and lifting the lid are two movements: even asked
  // for at once (or by a double click), the lid waits until the paper is clear.
  const slipWait = hadSlip && !slipOn ? SLIP_OFF_S : SLIP_OFF_S - (performance.now() - slipGoneAt.current) / 1000
  const unwrapDelay = Math.max(caseObi && !obiOff ? OBI_OFF_S : 0.06, slipWait)
  const lidDelay = open ? unwrapDelay : from * 0.42
  // When reopening on a later disc, let the lid clear the first leaf.
  const startTurn = open && !wasOpen ? lidDelay + 0.22 : 0
  const turnDelay = (i: number) => startTurn + Math.max(0, page > from ? i - from : from - 1 - i) * 0.42

  // Lift on a change of face. Returning from 360° to the same side
  // must keep the apparent scale, including during the first drag.
  const [lift, animateLift] = useAnimate<HTMLDivElement>()
  const isBack = view === 'back' || view === 'rear' || (isFree && Math.cos(targetRotY * Math.PI / 180) < 0)
  const wasBack = useRef(isBack)
  useEffect(() => {
    if (isBack === wasBack.current) return
    wasBack.current = isBack
    if (view === 'spine' || isFree || reducedMotion()) return
    void animateLift(lift.current, { z: [0, H * 0.32, 0] }, { duration: 0.85, ease: 'easeInOut' })
  }, [view, isFree, isBack, H, animateLift, lift])

  const body = {
    rotateX: targetRotX,
    rotateY: targetRotY,
    rotateZ: targetRoll,
    x: targetX,
    y: targetY,
    z: targetZ,
    scale: targetScale,
  }

  // Drive reflections from the animated pose, including intermediate spring frames.
  // A half-turn swaps the visible face. The sine response keeps the highlight continuous.
  function lightPose(yaw: number, pitch: number, roll: number) {
    const y = yaw * Math.PI / 180
    const x = pitch * Math.PI / 180
    return {
      '--light-deg': (yaw + pitch * .55 - roll).toFixed(1) + 'deg',
      '--glare-shift': (Math.sin(2 * y) * 44 - Math.sin(x) * 20).toFixed(1) + '%',
      '--cast': (-Math.sin(y) * H * .045).toFixed(1) + 'px',
      '--foreshorten': (.14 + .86 * Math.abs(Math.cos(y))).toFixed(3),
    }
  }

  const vars = {
    '--W': `${W}px`,
    '--H': `${H}px`,
    '--D': `${D}px`,
    '--lip-d': `${rimMm * mm}px`,
    '--insert-d': `${insertDepth}px`,
    '--panel': `${art.hasPlasticShell ? rimMm * mm : 0}px`,
    '--slot-d': `${slotMm * mm}px`,
    '--tab-d': `${tabMm * mm}px`,
    '--book-d': `${art.bookletMm * mm}px`,
    '--fold-inset': `${foldInsetMm * mm}px`,
    '--flange-d': `${flangeMm * mm}px`,
    '--hinge-bevel': `${BEVEL_RUN_MM * mm}px`,
    '--wall': `${LID_WALL_MM * mm}px`,
    '--base-inset': `${baseInsetMm * mm}px`,
    '--pin-depth': `${pinDepth}px`,
    '--tab-offset': `${BOOKLET_TAB_OFFSET_MM * mm}px`,
    '--tab-width': `${BOOKLET_TAB_DIAMETER_MM * mm}px`,
    '--pivot-x': `${hingePivotOffset}px`,
    '--pivot-z': `${art.hasHinge ? D / 2 - pinDepth : D / 2}px`,
    '--hinge': `${hingeWidth}px`,
    '--book-seat': art.bookletSeat,
    '--mm': `${mm}px`,
    '--paper': `${art.spinePaper * 100}%`,
    '--paper-w': `${D * art.spinePaper}px`,
    '--case-scale': targetScale,
    '--case-bg': art.color,
    '--tray-color': art.trayColor,
    '--case-ink': art.ink,
    ...lightPose(targetRotY, targetRotX, targetRoll),
  } as CSSProperties

  const isSleeve = art.caseType === 'sleeve'
  const isDigipak = art.caseType === 'digipak'
  const clearLid = art.hasPlasticShell && !art.frontCover && !art.insideFrontCover
  const clearBack = art.hasPlasticShell && art.trayType === 'clear' && !art.backInlay && !art.innerInlay
  const isFatbox = art.caseType === 'fatbox'

  // Each flip tray holds two discs back to back. Only an occupied opposite
  // well can show a reflective read side through the empty clear plastic.
  const renderDiscWell = (index: number, opposite?: number) => (
    <DiscWell
      art={art.discLabels[index] ?? art.discLabel}
      format={art.discFormats[index]}
      oppositeFormat={
        art.trayType === 'clear' && opposite !== undefined && !isHidden(opposite)
          ? art.discFormats[opposite]
          : undefined
      }
      index={index}
      selected={discIndex === index}
      playing={playing}
      hidden={isHidden(index)}
      flip={opposite !== undefined}
      showReverse={clearBack && opposite === undefined}
      sleeve={isSleeve}
      onDisc={clickable(index)}
      onReturn={returnable(index)}
    />
  )

  return (
    <div
      ref={stageRef}
      className={
        'jc-stage' +
        (canInteractiveOrbit ? ' interactive' : '') +
        (isFree ? ' is-free' : '') +
        (camera.zoom > 1 ? ' is-zoomed' : '') +
        (dragging ? ' is-dragging' : '')
      }
      style={{ ...vars, width: W * 2, height: H * 1.14 }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerLeave={(e) => {
        e.currentTarget.style.removeProperty('--observer')
        if (!dragState.current?.moved) dragState.current = null
      }}
      onPointerUp={finishPointer}
      onPointerCancel={finishPointer}
      onContextMenu={(e) => isFree && e.preventDefault()}
      onClickCapture={(e) => {
        if (suppressedClick.current) {
          e.stopPropagation()
          e.preventDefault()
        }
      }}
    >
      <motion.div
        className="jc-camera"
        initial={false}
        animate={{ x: camera.x, y: camera.y, scale: camera.zoom }}
        transition={dragging ? { duration: 0 } : fastSpring}
      >
        <div className="jc-view" style={enlarge > 1 ? { zoom: enlarge, transform: `scale(${1 / enlarge})` } : undefined}>
          <div className={'jc-shadow' + (open ? ' open' : '')} />
          <div ref={lift} className="jc-lift">
            <motion.div
              data-mesh="jewelCase"
              data-case-type={art.caseType}
              data-tray-type={art.trayType}
              data-clear-lid={clearLid || undefined}
              data-clear-back={clearBack || undefined}
              className={'jc' + (hideObi ? ' obi-off' : '') + (art.slipcase ? ' has-slip' : '') + (hideSlipcase ? ' slip-off' : '') + (open ? ' is-open' : '')}
              initial={false}
              animate={body}
              onUpdate={({ rotateX, rotateY, rotateZ }) => {
                const style = stageRef.current?.style
                if (!style || typeof rotateX !== 'number' || typeof rotateY !== 'number') return
                const light = lightPose(rotateY, rotateX, typeof rotateZ === 'number' ? rotateZ : 0)
                for (const [name, value] of Object.entries(light)) style.setProperty(name, value)
              }}
              transition={dragging || (isFree && autoRotate) ? { duration: 0, rotateZ: fastSpring } : isFree ? fastSpring : spring}
              style={{ width: W, height: H }}
            >
              {/* back base: back inlay / printed cardboard back */}
              <div className="jc-face jc-rear" data-mesh="backBase">
                {art.backInlay && <img className="jc-insert" data-mesh="backInlay" src={art.backInlay} alt={t('packaging.views.back')} draggable={false} />}
                {art.hasPlasticShell && art.backInlay && <div className="jc-rear-creases" aria-hidden="true" />}
                <div className="jc-pane" aria-hidden="true">
                  {art.hasHinge && <div className="jc-rear-slots" />}
                  <div className="jc-glare" />
                </div>
                {caseObi && <ObiStrip obi={caseObi} face="back" mm={mm} />}
              </div>

              {/* 4 outer edges: left spine, right opening edge (with thumb notch), top & bottom (with hinge sockets & mould seam) */}
              <div className="jc-edge jc-left">
                <SpinePaper art={art} className="jc-spine-paper" />
                <div className="jc-pane" aria-hidden="true">
                  {art.hasPlasticShell && <><i className="jc-edge-seam front" /><i className="jc-edge-seam rear" /></>}
                  <div className="jc-edge-gloss" />
                </div>
                {caseObi && !caseObi.reversed && <ObiStrip obi={caseObi} face="spine" mm={mm} />}
              </div>
              <div className="jc-edge jc-right">
                {!isDigipak && !isSleeve && <SpinePaper art={art} side="right" className="jc-spine-paper" />}
                {isDigipak && <div className="jc-digipak-sandwich" aria-hidden="true" />}
                {isSleeve && <div className="jc-sleeve-mouth" aria-hidden="true" />}
                <div className="jc-pane" aria-hidden="true">
                  {art.hasPlasticShell && (
                    <>
                      <i className="jc-edge-seam front" />
                      <i className="jc-edge-seam rear" />
                      <i className="jc-thumb-notch" />
                    </>
                  )}
                  <div className="jc-edge-gloss" />
                </div>
                {caseObi?.reversed && <ObiStrip obi={caseObi} face="spine" mm={mm} />}
              </div>
              {art.hasPlasticShell && <div className="jc-inner-edge" aria-hidden="true" />}
              {/* the back insert's spines fold up along the end walls: their inside shows through a clear tray */}
              {art.hasPlasticShell && art.trayType === 'clear' &&
                (['left', 'right'] as const).map((side) => {
                  if (art.blankPanels.includes(side === 'left' ? 'spine_inside' : 'spine_right_inside')) return null
                  const src = side === 'left' ? art.spineInsideUpload : art.spineRightInsideUpload
                  return (
                    <div
                      key={side}
                      className={'jc-spine-inside ' + side}
                      data-mesh="spineInsideInlay"
                      style={src ? undefined : { background: art.color }}
                      aria-hidden="true"
                    >
                      {src && <img src={src} alt="" draggable={false} />}
                    </div>
                  )
                })}
              {(['top', 'bottom'] as const).map(edge => (
                <div className={'jc-edge jc-' + edge} key={edge}>
                  {art.hasHinge && (
                    <>
                      <HingeSeat width={art.widthMm} thickness={D / mm} depth={flangeMm} pivotX={hingePivotOffset / mm} />
                      <i className="jc-socket" />
                    </>
                  )}
                  {isFatbox && <i className="jc-socket rear" />}
                </div>
              ))}

              {/* front OBI strip sits outside both hinge and lid so plastic ribs never draw over the paper */}
              {caseObi && <ObiStrip obi={caseObi} face="front" mm={mm} />}

              {/* disc tray: inner inlay visible through clear tray; holds the disc (or, in a multi-disc case, the odd last one) */}
              <div className={'jc-face jc-tray' + (flipTrayCount ? ' has-leaves' : '')} data-mesh="discTray">
                {art.innerInlay && (art.trayType === 'clear' || isSleeve) && (
                  <img className="jc-tray-insert" data-mesh="innerInlay" src={art.innerInlay} alt="" draggable={false} />
                )}
                {!isSleeve && <div className="jc-tray-floor" aria-hidden="true" />}
                {isDigipak && <div className="jc-digipak-tray-mount" aria-hidden="true" />}
                {isSleeve && <div className="jc-sleeve-pocket" aria-hidden="true" />}
                {art.hasPlasticShell && <div className="jc-tray-frame" aria-hidden="true" />}
                {baseDiscIndex !== undefined && renderDiscWell(baseDiscIndex)}
              </div>

              {/* multi-disc: flip trays, a disc on each side, turned like pages */}
              {Array.from({ length: flipTrayCount }, (_, i) => {
                const front = 2 * i
                const back = front + 1
                return (
                  <FlipTray
                    key={i}
                    index={i}
                    profile={trays}
                    solid={art.trayType === 'solid'}
                    turned={i < page}
                    left={hingeWidth / mm}
                    width={art.widthMm - hingeWidth / mm}
                    height={art.heightMm - 2 * baseInsetMm}
                    play={art.hasPlasticShell ? foldInsetMm * 1.2 : 1.5}
                    // as far as the lid, so that the tray lies in it
                    angle={art.hasPlasticShell ? -178 : -172}
                    delay={turnDelay(i)}
                    front={
                      <>
                        {renderDiscWell(front, back)}
                        {i === page && next && <Corners side="right" label={t('player.booklet.nextPage')} onTurn={next} />}
                      </>
                    }
                    back={
                      <>
                        {renderDiscWell(back, front)}
                        {i === page - 1 && prev && <Corners side="left" label={t('player.booklet.prevPage')} onTurn={prev} />}
                      </>
                    }
                  />
                )
              })}

              {/* The raised spine belongs to the tray. A flip tray brings its own and takes it along. */}
              {trays.base && <TraySpine shape={trays.base} solid={art.trayType === 'solid'} />}
              {art.hasHinge && <i className="jc-end-wall" aria-hidden="true" />}

              {/* front lid / front gatefold cover */}
              <motion.div
                className="jc-pivot"
                data-mesh={art.hasHinge ? 'hingePivot' : undefined}
                initial={false}
                animate={{ rotateY: open ? (art.hasPlasticShell ? -178 : -174) : 0 }}
                onUpdate={({ rotateY }) => {
                  if (typeof rotateY !== 'number' || !stageRef.current) return
                  lidAngle.current = Math.abs(rotateY)
                  if (!open && !lidShut && lidAngle.current < LID_SHUT_DEG) setLidShut(true)
                  const angle = -rotateY * Math.PI / 180
                  const style = stageRef.current.style
                  style.setProperty('--lid-glint', (-48 * Math.sin(2 * angle)).toFixed(1) + '%')
                  style.setProperty('--lid-shade', Math.max(0, Math.cos(angle) * .84 + .16).toFixed(2))
                  style.setProperty('--lid-reach', (100 * Math.max(0, Math.cos(angle))).toFixed(1) + '%')
                }}
                // without any motion there may be no update
                onAnimationComplete={() => !open && setLidShut(true)}
                // an outer case or an attached OBI slides off first
                transition={{ type: 'spring', stiffness: 98, damping: 19, mass: 1, delay: lidDelay }}
              >
                <div className="jc-lid" data-mesh="frontLid">
                  {art.hasPlasticShell && (
                    <>
                      <Suspense fallback={null}>
                        <LidFlanges
                          width={art.widthMm}
                          depth={flangeMm}
                          rim={rimMm}
                          slot={slotMm}
                          hinge={hingeWidth / mm}
                          pivotX={hingePivotOffset / mm}
                        />
                      </Suspense>
                      {(art.frontCover || art.insideFrontCover) && (
                        <div className="jc-booklet" aria-hidden="true">
                          {['fold', 'fore', 'head', 'foot'].map(edge => <i className={'jc-booklet-edge ' + edge} key={edge} />)}
                        </div>
                      )}
                      <BookletTabs />
                      {/* Two short moulded stops leave the middle free to lift the booklet. */}
                      {['top', 'bottom'].map(edge => (
                        <div key={edge} className={'jc-booklet-stop ' + edge} data-mesh="bookletStop" aria-hidden="true">
                          <i /><i />
                        </div>
                      ))}
                      <div className="jc-lid-flange right" aria-hidden="true">
                        <i className="jc-lid-pull" />
                      </div>
                      <div className="jc-lid-flange left" aria-hidden="true" />
                    </>
                  )}
                  <div
                    className="jc-face jc-lid-front"
                    onClick={onLid}
                    role={onLid ? 'button' : undefined}
                    tabIndex={onLid && !open && view !== 'back' && view !== 'spine' ? 0 : -1}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onLid?.()
                      }
                    }}
                    aria-label={t(slipOn ? 'packaging.caseActions.removeSlipcase' : 'packaging.caseActions.toggleLid')}
                  >
                    {art.frontCover && (
                      <div className="jc-cover" data-mesh="frontCover">
                        <img src={art.frontCover} alt={title} draggable={false} />
                      </div>
                    )}
                    {!art.hasPlasticShell && <div className="jc-cardboard-crease" aria-hidden="true" />}
                    <div className="jc-pane" aria-hidden="true">
                      <div className="jc-glare" />
                    </div>
                  </div>
                  <div className="jc-face jc-lid-in">
                    <div className="jc-pane" aria-hidden="true">
                      {art.hasPlasticShell && <div className="jc-lid-rails" />}
                      <div className="jc-glare" />
                    </div>
                    {art.insideFrontCover && (
                      <div
                        className="jc-lid-in-paper"
                        data-mesh="insideFrontCover"
                        data-turn={art.insideFrontCoverTurn || undefined}
                        style={{ '--inside-turn': art.insideFrontCoverTurn + 'deg' } as CSSProperties}
                        inert={!open || page > 0}
                      >
                        {inside}
                      </div>
                    )}
                    {isDigipak && <div className="jc-digipak-pocket" aria-hidden="true" />}
                    {/* once a tray is turned it covers the lid, and its own corners turn it back */}
                    {open && page === 0 && onLid && <Corners side="left" label={t('packaging.caseActions.closeCaseLid')} onTurn={onLid} />}
                  </div>
                </div>
              </motion.div>

              {art.slipcase && <Slipcase art={art} mm={mm} />}
            </motion.div>
          </div>
        </div>
      </motion.div>
    </div>
  )
}

/** Whether the browser still measures things right inside an element that is laid out larger. */
const CAN_ENLARGE = typeof Element !== 'undefined' && 'currentCSSZoom' in Element.prototype
const ENLARGED = [1, 2, 3, 4, 6, 8]

/**
 * How many times as large to lay the case out, to be scaled back down. Browsers
 * draw the parts of a 3D scene at the size they are laid out in and stretch
 * that, whatever size they end up on screen: a case zoomed in on would be
 * blurred however good its pictures are. It follows once the case rests, as all
 * of it has to be drawn anew.
 *
 * The density of the screen comes on top by itself, so it only limits this: at
 * 8 pixels for each, a case has those of a 4K scan. Parts much larger than that
 * are left out by the browser when they do not fit in its memory.
 */
function useCrispness(scale: number, moving: boolean) {
  const needed = CAN_ENLARGE ? scale * 1.15 : 0
  const allowed = ENLARGED.filter((n) => n === 1 || n * (window.devicePixelRatio || 1) <= 8)
  const wanted = allowed.find((n) => n >= needed) ?? allowed[allowed.length - 1]
  const [enlarge, setEnlarge] = useState(wanted)
  useEffect(() => {
    if (wanted === enlarge || moving) return
    const timer = setTimeout(() => setEnlarge(wanted), 220)
    return () => clearTimeout(timer)
  }, [wanted, enlarge, moving])
  return enlarge
}

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

/** One keyboard stop per tray (or lid), with two physical corners to grab. */
function Corners({ side, label, onTurn }: { side: 'left' | 'right'; label: string; onTurn: () => void }) {
  return (
    <>
      {(['top', 'bottom'] as const).map((edge) => (
        <button
          type="button"
          key={edge}
          className={`jc-corner ${side} ${edge}`}
          tabIndex={edge === 'top' ? 0 : -1}
          aria-label={label}
          onClick={(e) => {
            e.stopPropagation()
            onTurn()
          }}
        />
      ))}
    </>
  )
}

function DiscDataSide({ format }: { format: DiscFormat }) {
  return (
    <div className="cd cd-read-side" data-mesh="discDataSide" data-format={format} aria-hidden="true">
      <div className="cd-substrate" />
      <div className="cd-ring" />
      <div className="cd-hub" />
    </div>
  )
}

/** a disc in its moulded well (with moulded rim & 12-tooth rosette hub, or paper sleeve pocket) */
function DiscWell({
  art,
  format,
  oppositeFormat,
  showReverse,
  index,
  selected,
  playing,
  hidden,
  flip,
  sleeve,
  onDisc,
  onReturn,
}: {
  art: DiscArtwork
  format?: DiscFormat
  showReverse: boolean
  oppositeFormat?: DiscFormat
  index: number
  selected: boolean
  playing: boolean
  hidden?: boolean
  flip: boolean
  sleeve?: boolean
  onDisc?: (el: HTMLDivElement) => void
  onReturn?: (el: HTMLElement) => void
}) {
  const t = useT()
  return (
    <div className="jc-well" data-mesh="discWell">
      {hidden && oppositeFormat && <DiscDataSide format={oppositeFormat} />}
      {showReverse && !hidden && <DiscDataSide format={format ?? 'cd'} />}
      {!sleeve && (
        <>
          {/* a flip tray brings its own ribs */}
          {!flip && <><WellWall /><TrayRim /></>}
          <HubSeat />
          {/* 1.2 mm of polycarbonate */}
          {!hidden && ['', ' mid', ' top'].map((layer) => <div key={layer} className={'jc-disc-edge' + layer} aria-hidden="true" />)}
        </>
      )}
      {sleeve && <div className="jc-sleeve-liner" aria-hidden="true" />}
      <Disc
        art={art}
        format={format}
        dataIndex={index}
        size="var(--disc-size)"
        className={'jc-disc' + (selected && playing ? ' playing' : '') + (hidden ? ' out' : '')}
        onClick={hidden ? undefined : onDisc}
        label={t('library.album.playDisc')}
      />
      {!sleeve && <CenterHub />}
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
    </div>
  )
}

/**
 * One panel of an unfolded strip. While a picture loads, the copy shown before
 * it shows through: the shelf's on the spine, the display copy under an original.
 */
function stripBackground(url: string, from: number, to: number, spine = false) {
  const layers = [panelBackground(url, from, to)]
  const display = sized(url, DISPLAY_COPY)
  if (display && display !== url) layers.push(panelBackground(display, from, to))
  const shelf = spine ? shelfCopy(url, from, to) : undefined
  if (shelf) layers.push(panelBackground(shelf, 0, 1))
  return layeredBackground(...layers)
}

/**
 * The part of the OBI strip on one face of the case. The strip wraps outside the
 * hinge edge: front flap over the hinge + lid, middle panel over the left spine,
 * back flap over the rear. Reversed, it is turned half round with the case left
 * as it is: over the opening edge, front flap on the rear and back flap on the lid.
 * All three show contiguous slices of the unfolded OBI artwork.
 */
function ObiStrip({ obi, face, mm }: { obi: ObiArt; face: 'front' | 'spine' | 'back'; mm: number }) {
  const total = obi.backMm + obi.depthMm + obi.frontMm
  const part = obi.reversed && face !== 'spine' ? (face === 'front' ? 'back' : 'front') : face
  const [offset, width] =
    part === 'back' ? [0, obi.backMm] : part === 'spine' ? [obi.backMm, obi.depthMm] : [obi.backMm + obi.depthMm, obi.frontMm]
  const [from, to] = [offset / total, (offset + width) / total]
  return (
    <div
      className={'jc-obi jc-obi-' + face + (obi.reversed ? ' reversed' : '')}
      data-part={part}
      data-mesh="obiStrip"
      style={{
        width: part === 'spine' ? '100%' : width * mm,
        height: obi.heightMm * mm,
        ...stripBackground(obi.url, from, to, part === 'spine'),
      }}
    />
  )
}

/**
 * The paper outer case: closed on the spine, top and bottom, open on the right
 * where the case slides out. The front, spine and back show the unfolded scan;
 * without one they repeat the album's own cover, spine and back. Top and bottom
 * have scans of their own, or are plain paper in a chosen colour. An OBI is
 * wrapped around it and comes off with it.
 */
function Slipcase({ art, mm }: { art: CaseArt; mm: number }) {
  const { url, folds, color, top, bottom } = art.slipcase!
  const [a, b] = folds
  const strip = (face: 'front' | 'spine' | 'back') => art.obi && <ObiStrip obi={art.obi} face={face} mm={mm} />
  return (
    <div className="jc-slip" data-mesh="slipcase" style={{ '--slip-paper': color } as CSSProperties} aria-hidden="true">
      <div className="jc-slip-face back" style={url ? stripBackground(url, 0, a) : undefined}>
        {!url && art.backInlay && <img src={art.backInlay} alt="" draggable={false} />}
        {strip('back')}
      </div>
      <div className="jc-slip-face top">{top && <img src={top} alt="" draggable={false} />}</div>
      <div className="jc-slip-face bottom">{bottom && <img src={bottom} alt="" draggable={false} />}</div>
      <div className="jc-slip-face spine" style={url ? stripBackground(url, a, b, true) : undefined}>
        {!url && <SpinePaper art={art} className="jc-slip-paper" />}
        {!art.obi?.reversed && strip('spine')}
      </div>
      {art.obi?.reversed && <div className="jc-slip-face mouth">{strip('spine')}</div>}
      <div className="jc-slip-face front" style={url ? stripBackground(url, b, 1) : undefined}>
        {!url && art.frontCover && <img src={art.frontCover} alt="" draggable={false} />}
        {strip('front')}
      </div>
    </div>
  )
}
