import { Globe } from 'lucide-react'
import { useT } from '../i18n'

/** Says that an album was only released online. `icon`: where there is no room for words. */
export function DigitalMark({ icon = false }: { icon?: boolean }) {
  const label = useT()('library.digital')
  return (
    <span className="digital-mark" title={icon ? label : undefined} role={icon ? 'img' : undefined} aria-label={icon ? label : undefined}>
      <Globe size="1.1em" aria-hidden="true" />
      {!icon && label}
    </span>
  )
}
