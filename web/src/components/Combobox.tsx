import { AnimatePresence, motion } from 'motion/react'
import { Check, ChevronDown } from 'lucide-react'
import { useCallback, useId, useRef, useState, type InputHTMLAttributes } from 'react'
import { createPortal } from 'react-dom'
import { useFloating } from '../lib/floating'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'list'> & {
  value: string
  /** suggestions; anything else may still be typed */
  options: readonly string[]
  onChange: (value: string) => void
}

/** A text field with a list of suggestions, in place of <input list> and <datalist>. */
export function Combobox({ value, options, onChange, className, ...input }: Props) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const box = useRef<HTMLSpanElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const id = useId()
  const dismiss = useCallback(() => setOpen(false), [])
  const shown = open && options.length > 0
  const { place, dark, host, prepare } = useFloating(shown, box, list, dismiss)

  const show = () => {
    if (input.disabled || !options.length) return
    prepare()
    setActive(options.indexOf(value))
    setOpen(true)
  }
  const pick = (o: string) => {
    onChange(o)
    setOpen(false)
  }

  return (
    <span ref={box} className="ui-combo">
      <input
        {...input}
        className={className ?? 'input'}
        role="combobox"
        aria-expanded={shown}
        aria-controls={shown ? id : undefined}
        aria-autocomplete="list"
        aria-activedescendant={shown && active >= 0 ? `${id}-${active}` : undefined}
        value={value}
        onChange={(e) => {
          onChange(e.target.value)
          setOpen(false)
        }}
        onClick={show}
        onBlur={dismiss}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (!options.length) return
            e.preventDefault()
            if (!shown) show()
            else setActive((i) => (i < 0 && e.key === 'ArrowUp' ? options.length - 1 : (i + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length))
          } else if (shown && e.key === 'Enter' && active >= 0) {
            e.preventDefault()
            pick(options[active])
          } else if (shown && e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            dismiss()
          }
          input.onKeyDown?.(e)
        }}
      />
      {options.length > 0 && (
        <button
          type="button"
          tabIndex={-1}
          className="ui-combo-toggle"
          aria-hidden="true"
          disabled={input.disabled}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            // inside a <label>, the click would otherwise land on the input too
            e.preventDefault()
            if (shown) dismiss()
            else show()
          }}
        >
          <ChevronDown size={14} />
        </button>
      )}
      {createPortal(
        <AnimatePresence>
          {shown && place && (
            <motion.div
              ref={list}
              id={id}
              role="listbox"
              className={'ui-select-pop' + (dark ? ' ui-dark' : '')}
              style={{ left: place.left, minWidth: place.width, top: place.top, bottom: place.bottom, maxHeight: place.maxHeight }}
              initial={{ opacity: 0, y: place.up ? 6 : -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: place.up ? 4 : -4, scale: 0.98, transition: { duration: 0.12 } }}
              transition={{ type: 'spring', stiffness: 520, damping: 36 }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.preventDefault()}
              onMouseDown={(e) => e.preventDefault()}
            >
              {options.map((o, i) => (
                <div
                  key={o}
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={o === value}
                  className={'ui-option' + (i === active ? ' active' : '') + (o === value ? ' chosen' : '')}
                  onPointerMove={() => active !== i && setActive(i)}
                  onClick={() => pick(o)}
                >
                  <span className="ui-option-label">{o}</span>
                  {o === value && <Check size={14} className="ui-option-check" />}
                </div>
              ))}
            </motion.div>
          )}
        </AnimatePresence>,
        host,
      )}
    </span>
  )
}
