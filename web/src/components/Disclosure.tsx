import { ChevronRight } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Collapse } from './Collapse'

/** A heading that opens what is under it, in place of <details>. */
export function Disclosure({ summary, children, className, defaultOpen = false }: { summary: ReactNode; children: ReactNode; className?: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  return (
    <div className={'ui-disclosure' + (className ? ' ' + className : '') + (open ? ' open' : '')}>
      <button type="button" className="ui-disclosure-head" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
        <ChevronRight size={14} aria-hidden="true" />
        <span>{summary}</span>
      </button>
      <Collapse open={open}>
        <div id={id} className="ui-disclosure-body">{children}</div>
      </Collapse>
    </div>
  )
}
