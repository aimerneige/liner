import { Globe } from 'lucide-react'
import { LOCALE_LIST, useI18n, type Locale } from '../i18n'

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale, t } = useI18n()

  return (
    <div className={'lang-switch' + (compact ? ' compact' : '')} role="group" aria-label={t('common.nav.language')}>
      <Globe size={14} className="lang-switch-icon" aria-hidden="true" />
      <select
        className="lang-switch-select"
        value={locale}
        aria-label={t('common.nav.language')}
        onChange={(e) => setLocale(e.target.value as Locale)}
      >
        {LOCALE_LIST.map((item) => (
          <option key={item.code} value={item.code}>
            {item.label}
          </option>
        ))}
      </select>
    </div>
  )
}
