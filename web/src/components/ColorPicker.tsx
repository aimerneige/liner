import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../i18n'
import { hexToHsv, hsvToHex, type HSV } from '../lib/hsv'
import { useFloating } from '../lib/floating'
import { Range } from './Range'

interface Props {
  /** #rrggbb */
  value: string
  onChange: (hex: string) => void
  'aria-label': string
  title?: string
  className?: string
  /** replaces the swatch of the chosen colour */
  children?: ReactNode
}

const clamp = (n: number) => Math.min(1, Math.max(0, n))

/** A swatch that opens Liner's colour panel, in place of <input type="color">. */
export function ColorPicker(p: Props) {
  const t = useT()
  const [open, setOpen] = useState(false)
  // held apart from the hex, which forgets the hue of a grey and the saturation of black
  const [hsv, setHsv] = useState<HSV>({ h: 0, s: 0, v: 0 })
  const [draft, setDraft] = useState<string>()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const dismiss = useCallback(() => setOpen(false), [])
  const { place, dark, host, prepare } = useFloating(open, trigger, panel, dismiss, { maxHeight: 280, minWidth: 236 })
  const hex = hsvToHex(hsv)

  const show = () => {
    prepare()
    setHsv(hexToHsv(p.value) ?? { h: 0, s: 0, v: 0.27 })
    setDraft(undefined)
    setOpen(true)
  }
  const close = () => {
    setOpen(false)
    trigger.current?.focus()
  }
  const set = (next: HSV) => {
    setHsv(next)
    setDraft(undefined)
    p.onChange(hsvToHex(next))
  }
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    if (e.type === 'pointerdown') {
      e.currentTarget.setPointerCapture(e.pointerId)
      e.currentTarget.focus()
    } else if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const r = e.currentTarget.getBoundingClientRect()
    set({ ...hsv, s: clamp((e.clientX - r.left) / r.width), v: clamp(1 - (e.clientY - r.top) / r.height) })
  }

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={p.className ?? 'ui-swatch'}
        title={p.title}
        aria-label={p['aria-label']}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : show())}
      >
        {p.children ?? <span style={{ background: p.value }} />}
      </button>
      {createPortal(
        <AnimatePresence>
          {open && place && (
            <motion.div
              ref={panel}
              role="dialog"
              aria-label={p['aria-label']}
              className={'ui-color-pop' + (dark ? ' ui-dark' : '')}
              style={{ left: place.left, top: place.top, bottom: place.bottom }}
              initial={{ opacity: 0, y: place.up ? 6 : -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: place.up ? 4 : -4, scale: 0.98, transition: { duration: 0.12 } }}
              transition={{ type: 'spring', stiffness: 520, damping: 36 }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                e.stopPropagation()
                if (e.key === 'Escape' || e.key === 'Enter') {
                  e.preventDefault()
                  close()
                }
              }}
            >
              <div
                className="ui-color-area"
                style={{ '--hue': hsv.h } as CSSProperties}
                tabIndex={0}
                role="slider"
                aria-label={p['aria-label']}
                aria-valuetext={hex}
                aria-valuenow={Math.round(hsv.s * 100)}
                onPointerDown={drag}
                onPointerMove={drag}
                onKeyDown={(e) => {
                  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]
                  if (!d) return
                  e.preventDefault()
                  const step = e.shiftKey ? 0.1 : 0.02
                  set({ ...hsv, s: clamp(hsv.s + d[0] * step), v: clamp(hsv.v + d[1] * step) })
                }}
              >
                <i style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hex }} />
              </div>
              <Range className="ui-color-hue" min={0} max={359} value={Math.round(hsv.h)} aria-label={t('common.color.hue')} onChange={(h) => set({ ...hsv, h })} />
              <div className="ui-color-hex">
                <span style={{ background: hex }} />
                <input
                  className="input"
                  aria-label="Hex"
                  spellCheck={false}
                  maxLength={7}
                  value={draft ?? hex}
                  onChange={(e) => {
                    const parsed = e.target.value.replace('#', '').length === 6 ? hexToHsv(e.target.value) : null
                    if (parsed) set(parsed)
                    else setDraft(e.target.value)
                  }}
                  onBlur={() => setDraft(undefined)}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>,
        host,
      )}
    </>
  )
}
