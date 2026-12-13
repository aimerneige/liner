import { LanguageSwitcher } from '../../components/LanguageSwitcher'
import { useT } from '../../i18n'
import { Group, Row } from './parts'

export function InterfaceSection() {
  const t = useT()
  return (
    <Group>
      <Row label={t('common.nav.language')} hint={t('settings.thisBrowser')}>
        <LanguageSwitcher />
      </Row>
    </Group>
  )
}
