import type { CSSProperties, InputHTMLAttributes } from 'react'

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange' | 'min' | 'max'> & {
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}

/** Liner's slider: the track is filled up to the thumb. */
export function Range({ value, min, max, onChange, className, style, ...input }: Props) {
  const v = max > min ? Math.min(1, Math.max(0, (value - min) / (max - min))) : 0
  return (
    <input
      {...input}
      type="range"
      className={'range' + (className ? ' ' + className : '')}
      style={{ ...style, '--v': v } as CSSProperties}
      min={min}
      max={max}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  )
}
