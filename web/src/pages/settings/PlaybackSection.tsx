import { useT } from '../../i18n'
import { useStore } from '../../lumina/core/store'
import { Choice, Group, Row, Switch } from './parts'

/** Device-level options of Now Playing; its own drawer keeps the ones worth a live preview. */
export function PlaybackSection() {
  const t = useT()
  const s = useStore((st) => st.settings)
  const set = useStore((st) => st.setSetting)
  return (
    <>
      <Group>
        <Row label={t('settings.playback.quality')} hint={t('settings.playback.qualityHint')}>
          <Choice
            value={s.perf}
            options={[
              ['high', t('lyrics.lumina.settings.perfHigh')],
              ['balanced', t('lyrics.lumina.settings.perfBalanced')],
              ['eco', t('lyrics.lumina.settings.perfEco')],
            ]}
            onChange={(v) => set('perf', v)}
          />
        </Row>
        <Row label={t('lyrics.lumina.settings.latencyComp')} hint={t('lyrics.lumina.settings.latencyCompHint')}>
          <Switch label={t('lyrics.lumina.settings.latencyComp')} on={s.latencyComp} onChange={(v) => set('latencyComp', v)} />
        </Row>
      </Group>
      <p className="set-note">{t('settings.thisBrowser')}</p>
    </>
  )
}
