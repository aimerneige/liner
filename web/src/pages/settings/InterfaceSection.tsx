import { LanguageSwitcher } from '../../components/LanguageSwitcher'
import { Select } from '../../components/Select'
import { useI18n, useT } from '../../i18n'
import { usePrintStyle } from '../../lib/printStyle'
import { TITLE_LANGS, titleLangName, useSecondTitle } from '../../lib/songTitles'
import { useTheme } from '../../lib/theme'
import { Choice, Group, Row } from './parts'
import { PrintStylePicker } from './PrintStylePicker'

export function InterfaceSection() {
  const t = useT()
  const { choice, setTheme } = useTheme()
  const { style, setStyle } = usePrintStyle()
  const { pref, setPref } = useSecondTitle()
  const { locale } = useI18n()
  return (
    <>
      <Group>
        <Row label={t('common.nav.language')}>
          <LanguageSwitcher />
        </Row>
        <Row label={t('settings.interface.theme')} hint={t('settings.interface.themeHint')}>
          <Choice
            value={choice}
            options={[
              ['system', t('settings.interface.themeSystem')],
              ['light', t('settings.interface.themeLight')],
              ['dark', t('settings.interface.themeDark')],
            ]}
            onChange={setTheme}
          />
        </Row>
        <Row label={t('settings.interface.secondTitle')} hint={t('settings.interface.secondTitleHint')}>
          <Select
            className="select"
            aria-label={t('settings.interface.secondTitle')}
            value={pref}
            onChange={setPref}
            options={[
              { value: 'auto', label: t('settings.interface.secondTitleAuto') },
              { value: 'off', label: t('settings.interface.secondTitleOff') },
              ...TITLE_LANGS.map((value) => ({ value, label: titleLangName(value, locale) })),
            ]}
          />
        </Row>
        <Row label={t('settings.interface.printStyle')} hint={t('settings.interface.printStyleHint')} stacked>
          <PrintStylePicker value={style} onChange={setStyle} />
        </Row>
      </Group>
      <p className="set-note">{t('settings.thisBrowser')}</p>
    </>
  )
}
