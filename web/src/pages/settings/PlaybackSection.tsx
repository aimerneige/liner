import { useT } from '../../i18n'
import { useStore } from '../../lumina/core/store'
import { HOYO_GLYPHS_URL } from '../../lumina/core/fonts'
import { confirmDialog } from '../../components/ConfirmDialog'
import { TranslationSettings } from '../../components/AITranslation'
import { useUI } from '../../store/ui'
import { Choice, Group, Row, Switch } from './parts'

/** Device-level options of Now Playing; its own drawer keeps only the lyric effects, which want a live preview. */
export function PlaybackSection() {
  const t = useT()
  const canEdit = useUI((s) => s.me?.canEdit)
  const s = useStore((st) => st.settings)
  const set = useStore((st) => st.setSetting)
  const offsetCount = Object.keys(s.offsets).length
  const clearOffsets = async () => {
    if (!(await confirmDialog(t('settings.playback.clearOffsetsConfirm', { count: offsetCount }), { danger: true }))) return
    set('offsets', {})
  }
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
      <Group title={t('settings.playback.karaoke')}>
        <Row label={t('settings.playback.ktvMode')} hint={t('settings.playback.ktvModeHint')}>
          <Choice
            value={s.ktvMode}
            options={[
              ['track', t('lyrics.lumina.settings.ktvPreferTrack')],
              ['algorithm', t('lyrics.lumina.settings.ktvAlgorithm')],
            ]}
            onChange={(v) => set('ktvMode', v)}
          />
        </Row>
      </Group>
      <Group title={t('settings.playback.lyrics')}>
        <Row label={t('settings.playback.lyricSeek')} hint={t('settings.playback.lyricSeekHint')}>
          <Switch label={t('settings.playback.lyricSeek')} on={s.lyricSeek} onChange={(v) => set('lyricSeek', v)} />
        </Row>
        <Row
          label={t('settings.playback.hoyoFonts')}
          hint={
            <>
              {t('settings.playback.hoyoFontsHint')}{' '}
              <a href={HOYO_GLYPHS_URL} target="_blank" rel="noreferrer">
                HoYo Glyphs
              </a>
            </>
          }
        >
          <Switch label={t('settings.playback.hoyoFonts')} on={s.hoyoFonts} onChange={(v) => set('hoyoFonts', v)} />
        </Row>
      </Group>
      {canEdit && (
        <Group title={t('lyrics.ai.title')}>
          <div className="set-row stacked"><TranslationSettings /></div>
        </Group>
      )}
      <Group title={t('settings.playback.lyricsSync')}>
        <Row label={t('settings.playback.personalOffsets')} hint={t('settings.playback.personalOffsetsHint')}>
          <button className="btn sm" disabled={offsetCount === 0} onClick={() => void clearOffsets()}>
            {offsetCount === 0 ? t('settings.playback.noOffsets') : t('settings.playback.clearOffsets', { count: offsetCount })}
          </button>
        </Row>
      </Group>
      <p className="set-note">{t('settings.thisBrowser')}</p>
    </>
  )
}
