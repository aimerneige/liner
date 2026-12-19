import { useEffect, useRef, type CSSProperties } from 'react'
import { engine } from '../audio/engine'
import { DiscLabel } from './DiscLabel'
import type { DiscArtwork, DiscFormat } from '../packaging/types'
import './disc.css'

/**
 * Rotates an element with physical-feeling inertia: it spins up and coasts to
 * a stop instead of snapping. Driven by the shared engine ticker (one rAF).
 */
export function useSpin(ref: React.RefObject<HTMLElement | null>, spinning: boolean, rpm = 34) {
  const target = useRef(0)
  target.current = spinning ? (rpm * 360) / 60 : 0
  useEffect(() => {
    let angle = Math.random() * 360
    let vel = 0
    const unsub = engine.subscribe((f) => {
      const el = ref.current
      if (!el) return
      const goal = target.current
      // spin up quickly, coast down slowly (like a real platter)
      const k = goal > vel ? 3.2 : 1.1
      vel += (goal - vel) * (1 - Math.exp(-f.dt * k))
      if (Math.abs(vel) < 0.5 && goal === 0) vel = 0
      if (vel === 0) return
      angle = (angle + vel * f.dt) % 360
      el.style.transform = `rotate(${angle.toFixed(2)}deg)`
    })
    return unsub
  }, [ref])
}

interface DiscProps {
  art?: DiscArtwork
  format?: DiscFormat
  size?: number | string
  spinning?: boolean
  rpm?: number
  className?: string
  style?: CSSProperties
  label?: string
  dataIndex?: number
  onClick?: (el: HTMLDivElement) => void
}

/**
 * An optical disc (CD / DVD / Blu-ray): printed label between the clear inner
 * clamping hub (with stacking ring & mirror band) and clear polycarbonate outer
 * rim, with a light-angle-aware iridescent diffraction sheen.
 * Proportions follow ECMA-130 (Ø120 mm, hole Ø15 mm, print Ø23–116 mm).
 */
export function Disc({ art, format = 'cd', size = 240, spinning = false, rpm, className, style, label, dataIndex, onClick }: DiscProps) {
  const root = useRef<HTMLDivElement>(null)
  const rot = useRef<HTMLDivElement>(null)
  useSpin(rot, spinning, rpm)
  const trigger = onClick
    ? (e?: React.MouseEvent | React.KeyboardEvent) => {
        e?.stopPropagation()
        if (root.current) onClick(root.current)
      }
    : undefined
  return (
    <div
      ref={root}
      data-mesh="disc"
      data-format={format}
      data-disc-index={dataIndex}
      className={'cd ' + (className ?? '')}
      style={{ '--cd': typeof size === 'number' ? `${size}px` : size, ...style } as CSSProperties}
      onClick={trigger}
      role={trigger ? 'button' : undefined}
      tabIndex={trigger ? 0 : undefined}
      aria-label={label}
      onKeyDown={trigger ? (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), trigger(e)) : undefined}
    >
      <div className="cd-rot" ref={rot}>
        <div className="cd-substrate" />
        {art ? <DiscLabel className="cd-art" art={art} /> : <div className="cd-art cd-blank" data-mesh="discLabel" />}
        <div className="cd-ring" />
      </div>
      <div className="cd-sheen" />
      <div className="cd-hub" />
    </div>
  )
}
