import { Globe } from 'lucide-react'
import { LOCALE_LIST, useI18n, type Locale } from '../i18n'
import { Select } from './Select'

export function LanguageSwitcher({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale, t } = useI18n()

  return (
    <div className={'lang-switch' + (compact ? ' compact' : '')} role="group" aria-label={t('common.nav.language')}>
      <Globe size={14} className="lang-switch-icon" aria-hidden="true" />
      <Select
        className="lang-switch-select"
        value={locale}
        aria-label={t('common.nav.language')}
        onChange={(v) => setLocale(v as Locale)}
        options={LOCALE_LIST.map((item) => ({ value: item.code, label: item.label }))}
      />
    </div>
  )
}
