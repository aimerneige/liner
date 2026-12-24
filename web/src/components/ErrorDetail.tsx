import { useT } from '../i18n'
import { Disclosure } from './Disclosure'

/** The server's own words about an error, folded away under its translation. */
export function ErrorDetail({ text }: { text?: string }) {
  const t = useT()
  if (!text) return null
  return (
    <Disclosure className="error-detail" summary={t('common.actions.errorDetail')}>
      <code>{text}</code>
    </Disclosure>
  )
}
