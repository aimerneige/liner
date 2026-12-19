import gsap from 'gsap'
import { useLayoutEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import type { DiscArtwork, DiscFormat } from '../packaging/types'
import { Disc } from './Disc'

export interface DiscFlight {
  id: number
  direction: 'out' | 'return'
  index: number
  art: DiscArtwork
  format?: DiscFormat
  from: DOMRect
  to: DOMRect
  onLand: () => void
}

export function findPlayerDiscRect(): DOMRect {
  // Now Playing's CD deck: the disc goes in and out through the tray slot
  const slot = document.querySelector<HTMLElement>('.np .hf-slot')
  if (slot) {
    const r = slot.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) {
      const size = r.height * 1.6
      return new DOMRect(r.left + r.width / 2 - size / 2, r.top + r.height / 2 - size / 2, size, size)
    }
  }
  const existing = document.querySelector<HTMLElement>('.playerbar .pb-disc')
  if (existing) {
    const r = existing.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) return r
  }
  const left = document.querySelector<HTMLElement>('.playerbar .pb-left')
  if (left) {
    const r = left.getBoundingClientRect()
    const size = 54
    return new DOMRect(r.left + 14, r.top + (r.height - size) / 2, size, size)
  }
  return new DOMRect(36, window.innerHeight - 69, 54, 54)
}

export function FlyingDisc({ flight, onDone }: { flight: DiscFlight; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const doneRef = useRef(onDone)
  doneRef.current = onDone
  const landRef = useRef(flight.onLand)
  landRef.current = flight.onLand
  // the flight object may be replaced while in the air (e.g. marked landed);
  // only a new flight id restarts the animation
  const flightRef = useRef(flight)
  flightRef.current = flight

  const isReturn = flight.direction === 'return'
  const size = isReturn
    ? Math.max(flight.to.width, flight.to.height)
    : Math.max(flight.from.width, flight.from.height)

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { from, to } = flightRef.current
    const startX = from.left + (from.width - size) / 2
    const startY = from.top + (from.height - size) / 2
    const endX = to.left + (to.width - size) / 2
    const endY = to.top + (to.height - size) / 2

    let landed = false
    const land = () => {
      if (landed) return
      landed = true
      landRef.current()
    }

    const tl = gsap.timeline({
      onComplete: () => {
        land()
        doneRef.current()
      },
    })

    if (isReturn) {
      const startScale = from.width / size
      gsap.set(el, { x: startX, y: startY, scale: startScale, rotation: 0, opacity: 1 })
      // Arc out of the bottom-left player bar, lift over the hub, and settle back onto the tray.
      tl.to(el, { x: endX, duration: 0.54, ease: 'power2.inOut' }, 0)
        .to(el, { y: endY - 26, duration: 0.54, ease: 'power2.out' }, 0)
        .to(el, { scale: 1.05, rotation: -360, duration: 0.54, ease: 'power2.inOut' }, 0)
        .to(el, { y: endY, scale: 1, duration: 0.18, ease: 'power2.in' }, 0.54)
        .call(land, [], 0.72)
        .to(el, { opacity: 0, duration: 0.1, ease: 'power1.out' }, 0.72)
    } else {
      const endScale = to.width / size
      gsap.set(el, { x: startX, y: startY, scale: 1, rotation: 0, opacity: 1 })
      // Lift off the tray hub, then arc and spin into the bottom-left player disc.
      tl.to(el, { y: startY - 32, scale: 1.07, rotation: -18, duration: 0.22, ease: 'power2.out' })
        .to(el, { x: endX, duration: 0.56, ease: 'power2.inOut' }, 0.2)
        .to(el, { y: endY, duration: 0.56, ease: 'power3.in' }, 0.2)
        .to(el, { scale: endScale, rotation: 360, duration: 0.56, ease: 'power2.inOut' }, 0.2)
        .call(land, [], 0.76)
        .to(el, { opacity: 0, scale: endScale * 0.94, duration: 0.16, ease: 'power1.out' }, 0.76)
    }

    return () => {
      tl.kill()
    }
  }, [flight.id, isReturn, size])

  return createPortal(
    <div ref={ref} className="cv-flying-disc" aria-hidden="true" style={{ width: size, height: size }}>
      <Disc art={flight.art} format={flight.format} size="100%" />
    </div>,
    document.body,
  )
}
