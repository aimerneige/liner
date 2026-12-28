import { api } from '../../api/client'
import { Select } from '../../components/Select'
import { useT } from '../../i18n'
import { lyricsFirstOptions } from '../../lyrics/first'
import { JobsLink } from './JobsSection'
import { Group, Row } from './parts'
import { PrecedenceNote, ServerToggle, useServerSettings } from './serverSettings'
import { WebFontsGroup } from './WebFontsGroup'

/** Where lyrics come from, and the fonts they are shown in: for everyone, unlike the options under Playback. */
export function LyricsSection() {
  const t = useT()
  const { settings, busy, save, pending } = useServerSettings()
  if (!settings) return pending
  const rest = { settings, busy, save }
  return (
    <>
      <Group>
        <ServerToggle name="autoLyrics" label={t('settings.server.autoLyrics')} hint={t('settings.server.autoLyricsHint')} {...rest} />
        <ServerToggle name="netease" label={t('settings.server.netease')} hint={t('settings.server.neteaseHint')} {...rest} />
        {settings.netease.value && (
          <Row label={t('settings.server.lyricsFirst')} hint={t('settings.server.lyricsFirstHint')}>
            <Select
              className="select"
              aria-label={t('settings.server.lyricsFirst')}
              value={settings.lyricsFirst}
              disabled={busy}
              onChange={(v) => void save(() => api.saveLyricsFirst(v))}
              options={lyricsFirstOptions(t)}
            />
          </Row>
        )}
      </Group>
      <JobsLink>{t('settings.server.lyricsScan')}</JobsLink>
      <WebFontsGroup />
      <PrecedenceNote />
    </>
  )
}
