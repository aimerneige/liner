import { useState, type ComponentProps } from 'react'
import { parse } from './fields'

type Rest = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'onBlur' | 'onFocus'>

/**
 * A tag's text. It is taken over with every key, but what is on screen stays
 * as it was typed until the field is left: a space or ";" at the end is not
 * yet a mistake.
 */
export function TagInput({ value, long, onText, onDone, ...rest }: Rest & {
  value: string
  /** several lines, kept as they are: lyrics, a long comment */
  long?: boolean
  onText: (values: string[]) => void
  onDone?: () => void
}) {
  const [typed, setTyped] = useState<string | null>(null)
  const common = {
    value: typed ?? value,
    onChange: (e: { target: { value: string } }) => {
      const v = e.target.value
      setTyped(v)
      onText(long ? (v ? [v] : []) : parse(v))
    },
    onBlur: () => {
      setTyped(null)
      onDone?.()
    },
    spellCheck: false,
  }
  if (long)
    return <textarea {...common} className="textarea" rows={Math.min(9, common.value.split('\n').length + 1)} placeholder={rest.placeholder} aria-label={rest['aria-label']} />
  return <input {...rest} {...common} className="input" />
}
