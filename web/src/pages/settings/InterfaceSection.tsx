import { LanguageSwitcher } from '../../components/LanguageSwitcher'
import { useT } from '../../i18n'
import { useTheme } from '../../lib/theme'
import { Choice, Group, Row } from './parts'

export function InterfaceSection() {
  const t = useT()
  const { choice, setTheme } = useTheme()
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
      <Row label={t('common.nav.language')} hint={t('settings.thisBrowser')}>
        <LanguageSwitcher />
      </Row>
    </Group>
  )
}
