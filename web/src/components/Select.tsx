import { AnimatePresence, motion } from 'motion/react'
import { Check, ChevronDown } from 'lucide-react'
import { useCallback, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useFloating } from '../lib/floating'

export interface SelectOption<V extends string = string> {
  value: V
  label: ReactNode
  /** typed to jump to the option; defaults to label when it is a string */
  text?: string
  disabled?: boolean
}

interface Props<V extends string> {
  value: V
  options: readonly SelectOption<V>[]
  onChange: (value: V) => void
  /** the trigger's classes; 'select' draws it like a text field */
  className?: string
  style?: CSSProperties
  disabled?: boolean
  'aria-label'?: string
  title?: string
  /** replaces the chosen option's label inside the trigger */
  display?: ReactNode
  /** hide the chevron, for triggers that draw their own face */
  bare?: boolean
  /** after a pick by mouse or touch, let the page's shortcuts have the keyboard again */
  releaseFocus?: boolean
}

/** Liner's dropdown: a button that opens a list of options in a floating panel. */
export function Select<V extends string>(p: Props<V>) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const id = useId()
  const chosen = p.options.findIndex((o) => o.value === p.value)

  const dismiss = useCallback(() => setOpen(false), [])
  const { place, dark, host, prepare } = useFloating(open, trigger, list, dismiss)

  const show = () => {
    if (p.disabled) return
    prepare()
    setActive(chosen >= 0 ? chosen : p.options.findIndex((o) => !o.disabled))
    setOpen(true)
  }
  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) trigger.current?.focus()
  }
  const pick = (i: number) => {
    const o = p.options[i]
    if (!o || o.disabled) return
    close()
    if (o.value !== p.value) p.onChange(o.value)
  }

  useLayoutEffect(() => {
    if (!open || active < 0) return
    list.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  const step = (from: number, dir: 1 | -1) => {
    const n = p.options.length
    for (let k = 1; k <= n; k++) {
      const i = (((from + dir * k) % n) + n) % n
      if (!p.options[i].disabled) return i
    }
    return from
  }
  const edge = (dir: 1 | -1) => step(dir === 1 ? -1 : p.options.length, dir)

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault()
        show()
      }
      return
    }
    // keys meant for the list must not reach the player's shortcuts or a dialog's Escape
    e.stopPropagation()
    switch (e.key) {
      case 'Escape':
        e.preventDefault()
        close()
        break
      case 'Tab':
        close(false)
        break
      case 'ArrowDown':
        e.preventDefault()
        setActive((i) => step(i, 1))
        break
      case 'ArrowUp':
        e.preventDefault()
        setActive((i) => step(i, -1))
        break
      case 'Home':
      case 'PageUp':
        e.preventDefault()
        setActive(edge(1))
        break
      case 'End':
      case 'PageDown':
        e.preventDefault()
        setActive(edge(-1))
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        pick(active)
        break
      default:
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          const now = Date.now()
          const t = typed.current
          t.text = (now - t.at > 700 ? '' : t.text) + e.key.toLowerCase()
          t.at = now
          const text = (o: SelectOption<V>) => (o.text ?? (typeof o.label === 'string' ? o.label : String(o.value))).toLowerCase()
          const n = p.options.length
          for (let k = t.text.length > 1 ? 0 : 1; k <= n; k++) {
            const i = (active + k) % n
            if (!p.options[i].disabled && text(p.options[i]).startsWith(t.text)) {
              setActive(i)
              break
            }
          }
        }
    }
  }

  const current = p.options[chosen]
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className={'ui-select ' + (p.className ?? 'select') + (p.bare ? ' bare' : '') + (open ? ' open' : '')}
        style={p.style}
        disabled={p.disabled}
        title={p.title}
        aria-label={p['aria-label']}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        onClick={() => (open ? close() : show())}
        onKeyDown={onKey}
      >
        <span className="ui-select-value">{p.display ?? current?.label}</span>
        {!p.bare && <ChevronDown size={14} className="ui-select-chev" aria-hidden="true" />}
      </button>
      {createPortal(
        <AnimatePresence>
          {open && place && (
            <motion.div
              ref={list}
              id={id}
              role="listbox"
              aria-label={p['aria-label']}
              className={'ui-select-pop' + (dark ? ' ui-dark' : '')}
              style={{ left: place.left, minWidth: place.width, top: place.top, bottom: place.bottom, maxHeight: place.maxHeight }}
              initial={{ opacity: 0, y: place.up ? 6 : -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: place.up ? 4 : -4, scale: 0.98, transition: { duration: 0.12 } }}
              transition={{ type: 'spring', stiffness: 520, damping: 36 }}
              // a portal still bubbles through React: keep drag handles and click handlers above the trigger out of it
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.preventDefault()}
            >
              {p.options.map((o, i) => (
                <div
                  key={o.value}
                  id={`${id}-${i}`}
                  data-value={o.value}
                  data-i={i}
                  role="option"
                  aria-selected={i === chosen}
                  aria-disabled={o.disabled || undefined}
                  className={'ui-option' + (i === active ? ' active' : '') + (i === chosen ? ' chosen' : '') + (o.disabled ? ' disabled' : '')}
                  onPointerMove={() => !o.disabled && active !== i && setActive(i)}
                  onClick={() => {
                    pick(i)
                    if (p.releaseFocus && !o.disabled) trigger.current?.blur()
                  }}
                >
                  <span className="ui-option-label">{o.label}</span>
                  {i === chosen && <Check size={14} className="ui-option-check" />}
                </div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>,
        host,
      )}
    </>
  )
}
