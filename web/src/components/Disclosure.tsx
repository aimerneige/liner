import { ChevronRight } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Collapse } from './Collapse'

/** A heading that opens what is under it, in place of <details>. `action` stays in view beside the heading. */
export function Disclosure({ summary, children, className, action, defaultOpen = false }: { summary: ReactNode; action?: ReactNode; children: ReactNode; className?: string; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  const id = useId()
  const head = (
    <button type="button" className="ui-disclosure-head" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>
      <ChevronRight size={14} aria-hidden="true" />
      <span>{summary}</span>
    </button>
  )
  return (
    <div className={'ui-disclosure' + (className ? ' ' + className : '') + (open ? ' open' : '')}>
      {action ? (
        <div className="ui-disclosure-bar">
          {head}
          {action}
        </div>
      ) : (
        head
      )}
      <Collapse open={open}>
        <div id={id} className="ui-disclosure-body">{children}</div>
      </Collapse>
    </div>
  )
}
