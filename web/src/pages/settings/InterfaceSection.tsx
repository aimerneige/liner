import { LanguageSwitcher } from '../../components/LanguageSwitcher'
import { useT } from '../../i18n'
import { usePrintStyle } from '../../lib/printStyle'
import { useTheme } from '../../lib/theme'
import { getArtworkStyleLabel } from '../../packaging/labels'
import { ARTWORK_STYLES } from '../../packaging/types'
import { Choice, Group, Row } from './parts'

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
      <Row label={t('settings.interface.printStyle')} hint={t('settings.interface.printStyleHint')}>
        <Choice value={style} options={ARTWORK_STYLES.map((s) => [s, getArtworkStyleLabel(s, t)] as const)} onChange={setStyle} />
      </Row>
      <Row label={t('common.nav.language')} hint={t('settings.thisBrowser')}>
        <LanguageSwitcher />
      </Row>
    </Group>
  )
}
