import { LanguageSwitcher } from '../../components/LanguageSwitcher'
import { useT } from '../../i18n'
import { usePrintStyle } from '../../lib/printStyle'
import { useTheme } from '../../lib/theme'
import { Choice, Group, Row } from './parts'
import { PrintStylePicker } from './PrintStylePicker'

export function InterfaceSection() {
  const t = useT()
  const { choice, setTheme } = useTheme()
  const { style, setStyle } = usePrintStyle()
  return (
    <Group>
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
      <Row label={t('settings.interface.printStyle')} hint={t('settings.interface.printStyleHint')} stacked>
        <PrintStylePicker value={style} onChange={setStyle} />
      </Row>
      <Row label={t('common.nav.language')} hint={t('settings.thisBrowser')}>
        <LanguageSwitcher />
      </Row>
    </Group>
  )
}
