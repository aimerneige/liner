import { useState, type ChangeEvent, type ComponentProps } from 'react'
import { useDrafts } from './drafts'
import { parse, show } from './fields'

const whole = (v: string) => (v ? [v] : [])

/**
 * The props of a tag's text field. It is taken over with every key, but what
 * is on screen stays as it was typed until the field is left: a space or ";"
 * at the end is not yet a mistake. A value that changed otherwise meanwhile,
 * by undo or by filling in, shows at once.
 */
export function useTyped(value: string, onText: (values: string[]) => void, long = false) {
  const [typed, setTyped] = useState<string | null>(null)
  const read = long ? whole : parse
  return {
    value: typed !== null && show(read(typed)) === value ? typed : value,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setTyped(e.target.value)
      onText(read(e.target.value))
    },
    onBlur: () => {
      setTyped(null)
      useDrafts.getState().endRun()
    },
    spellCheck: false,
    autoComplete: 'off',
  }
}

type Rest = Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'onBlur'>

export function TagInput({ value, long, onText, ...rest }: Rest & {
  value: string
  /** several lines, kept as they are: lyrics, a long comment */
  long?: boolean
  onText: (values: string[]) => void
}) {
  const input = useTyped(value, onText, long)
  if (long)
    return <textarea {...input} className="textarea" rows={Math.min(9, input.value.split('\n').length + 1)} placeholder={rest.placeholder} aria-label={rest['aria-label']} />
  return <input {...rest} {...input} className="input" />
}
