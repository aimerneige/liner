import { Link } from 'react-router-dom'
import { useT } from '../../i18n'
import { knowsNetwork, QUALITIES, type Quality } from '../../audio/quality'
import { canDownload } from '../../lib/downloads'
import { useStore } from '../../lumina/core/store'
import { HOYO_GLYPHS_URL } from '../../lumina/core/fonts'
import { confirmDialog } from '../../components/ConfirmDialog'
import { Select } from '../../components/Select'
import { chooseOutput, useAudioOutput } from '../../lib/audioOutput'
import { plainPlayback } from '../../audio/ios'
import { client } from '../../lib/desktop'
import { Choice, Group, Row, Switch } from './parts'

/** Device-level options of Now Playing; its own drawer keeps only the lyric effects, which want a live preview. */
export function PlaybackSection() {
  const t = useT()
  const s = useStore((st) => st.settings)
  const set = useStore((st) => st.setSetting)
  const offsetCount = Object.keys(s.offsets).length
  const clearOffsets = async () => {
    if (!(await confirmDialog(t('settings.playback.clearOffsetsConfirm', { count: offsetCount }), { danger: true }))) return
    set('offsets', {})
  }
  return (
    <>
      {client && <OutputGroup />}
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
        {/* iOS does not let a page set the volume */}
        {!plainPlayback && (
          <Row label={t('settings.playback.replayGain')} hint={t('settings.playback.replayGainHint')}>
            <Choice
              value={s.replayGain}
              options={[
                ['off', t('settings.playback.replayGainOff')],
                ['album', t('settings.playback.replayGainAlbum')],
                ['track', t('settings.playback.replayGainTrack')],
              ]}
              onChange={(v) => set('replayGain', v)}
            />
          </Row>
        )}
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
      <QualityGroup />
      <Group title={t('settings.playback.lyrics')}>
        <Row label={t('settings.playback.lyricSeek')} hint={t('settings.playback.lyricSeekHint')}>
          <Switch label={t('settings.playback.lyricSeek')} on={s.lyricSeek} onChange={(v) => set('lyricSeek', v)} />
        </Row>
        <Row label={t('lyrics.lumina.settings.latencyComp')} hint={t('lyrics.lumina.settings.latencyCompHint')}>
          <Switch label={t('lyrics.lumina.settings.latencyComp')} on={s.latencyComp} onChange={(v) => set('latencyComp', v)} />
        </Row>
        <Row label={t('settings.playback.personalOffsets')} hint={t('settings.playback.personalOffsetsHint')}>
          <button className="btn sm" disabled={offsetCount === 0} onClick={() => void clearOffsets()}>
            {offsetCount === 0 ? t('settings.playback.noOffsets') : t('settings.playback.clearOffsets', { count: offsetCount })}
          </button>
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
      <p className="set-note">{t('settings.thisBrowser')}</p>
    </>
  )
}

/** How much data songs may take, when streamed and when kept in this browser. */
function QualityGroup() {
  const t = useT()
  const s = useStore((st) => st.settings)
  const set = useStore((st) => st.setSetting)
  const options = QUALITIES.map((q) => ({ value: q, label: q === 'original' ? t('settings.playback.original') : `${q} kbps` }))
  const pick = (label: string, value: Quality, onChange: (q: Quality) => void) => <Select className="select" aria-label={label} value={value} onChange={onChange} options={options} />
  return (
    <Group>
      <Row label={t('settings.playback.streaming')} hint={t('settings.playback.streamingHint')}>
        {pick(t('settings.playback.streaming'), s.streamQuality, (q) => set('streamQuality', q))}
      </Row>
      {knowsNetwork() && s.streamQuality !== 'original' && (
        <Row label={t('settings.playback.streamingWhen')}>
          <Choice
            value={s.streamWhen}
            options={[
              ['cellular', t('settings.playback.streamingCellular')],
              ['always', t('settings.playback.streamingAlways')],
            ]}
            onChange={(v) => set('streamWhen', v)}
          />
        </Row>
      )}
      {canDownload && (
        <>
          <Row label={t('settings.playback.downloads')} hint={t('settings.playback.downloadsHint')}>
            {pick(t('settings.playback.downloads'), s.downloadQuality, (q) => set('downloadQuality', q))}
          </Row>
          <Row label={t('library.downloads.title')}>
            <Link className="btn sm" to="/downloads">
              {t('library.downloads.show')}
            </Link>
          </Row>
        </>
      )}
    </Group>
  )
}

/** The device Liner plays on, when it is not to be the system's. */
function OutputGroup() {
  const t = useT()
  const { chosen, devices } = useAudioOutput()
  const away = chosen && !devices.some((d) => d.id === chosen.id)
  return (
    <Group title={t('desktop.output.title')}>
      <Row label={t('desktop.output.device')} hint={t('desktop.output.hint')}>
        <Select
          className="select"
          aria-label={t('desktop.output.device')}
          value={chosen?.id ?? ''}
          onChange={(id) => void chooseOutput(id ? (devices.find((d) => d.id === id) ?? chosen) : null)}
          options={[
            { value: '', label: t('desktop.output.system') },
            ...devices.map((d) => ({ value: d.id, label: d.name })),
            ...(away ? [{ value: chosen.id, label: t('desktop.output.away', { name: chosen.name }) }] : []),
          ]}
        />
      </Row>
    </Group>
  )
}
