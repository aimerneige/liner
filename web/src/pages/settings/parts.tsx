import { motion } from 'motion/react'
import { useId, type ReactNode } from 'react'

/** A titled card holding one or more rows. */
export function Group({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="set-group">
      {title && <h3>{title}</h3>}
      <div className="set-card">{children}</div>
    </div>
  )
}

/** One setting: label and hint on the left, its control on the right (or below, when `stacked`). */
export function Row({ label, hint, stacked, children }: { label: ReactNode; hint?: ReactNode; stacked?: boolean; children?: ReactNode }) {
  return (
    <div className={'set-row' + (stacked ? ' stacked' : '')}>
      <div className="set-label">
        <div>{label}</div>
        {hint && <small>{hint}</small>}
      </div>
      {children && <div className="set-control">{children}</div>}
    </div>
  )
}

export function Switch({ label, on, disabled, onChange }: { label: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button className={'set-switch' + (on ? ' on' : '')} role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)}>
      <span />
    </button>
  )
}

export function Choice<T extends string>({ value, options, onChange }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void }) {
  const id = useId()
  return (
    <div className="seg">
      {options.map(([v, label]) => (
        <button key={v} className={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => onChange(v)}>
          {v === value && <motion.span layoutId={id} className="seg-pill" transition={{ type: 'spring', stiffness: 500, damping: 36 }} />}
          {label}
        </button>
      ))}
    </div>
  )
}
