import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api, type ServerSettings } from '../../api/client'
import { useT } from '../../i18n'
import { toast, useUI } from '../../store/ui'
import { Group, Row } from './parts'
import { PrecedenceNote, ServerToggle, useServerSettings } from './serverSettings'

/** Where releases, titles and pictures may be looked up. */
export function OnlineSection() {
  const t = useT()
  const { settings, setSettings, busy, save, pending } = useServerSettings()
  if (!settings) return pending
  const rest = { settings, busy, save }
  return (
    <>
      <Group>
        <ServerToggle name="musicbrainz" label="MusicBrainz" hint={t('settings.server.musicbrainzHint')} {...rest} />
        {settings.musicbrainz.value && (
          <ServerToggle
            name="scanArchive"
            label={t('settings.server.scanArchive')}
            hint={
              <>
                {t('settings.server.scanArchiveHint')}
                {settings.scanArchive.value && (
                  <Link className="set-link" to="/settings/releases">
                    {t('settings.server.archiveLibrary')}
                  </Link>
                )}
              </>
            }
            {...rest}
          />
        )}
        <ServerToggle name="vgmdb" label="VGMdb" hint={t('settings.server.vgmdbHint')} {...rest} />
      </Group>
      <Group>
        <ServerToggle name="albumCovers" label={t('settings.server.albumCovers')} hint={t('settings.server.albumCoversHint')} {...rest} />
        <ServerToggle name="artistImages" label={t('settings.server.artistImages')} hint={t('settings.server.artistImagesHint')} {...rest} />
      </Group>
      <Group title="Fanart.tv">
        <FanartForm settings={settings} onSaved={setSettings} />
      </Group>
      <PrecedenceNote />
    </>
  )
}

function FanartForm({ settings, onSaved }: { settings: ServerSettings; onSaved: (s: ServerSettings) => void }) {
  const t = useT()
  const [keys, setKeys] = useState({ project: '', personal: '' })
  const [busy, setBusy] = useState(false)
  const save = async (action: 'save' | 'clear' | 'reset') => {
    setBusy(true)
    try {
      onSaved(action === 'reset' ? await api.resetFanart() : await api.saveFanart(action === 'clear'
        ? { project: '', personal: '' }
        : { project: keys.project.trim() || undefined, personal: keys.personal.trim() || undefined }))
      setKeys({ project: '', personal: '' })
      await useUI.getState().refreshMe()
      toast(t('common.actions.saved'), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const state = settings.fanart
  return (
    <form noValidate className="llm-form" onSubmit={(e) => { e.preventDefault(); void save('save') }}>
      <Row stacked label={<a href="https://fanart.tv/get-an-api-key/" target="_blank" rel="noreferrer">{t('common.fanart.getKey')} ↗</a>}
        hint={<>{t('common.fanart.guide')} {!settings.musicbrainz.value && t('common.errors.releaseLookupOff')}</>}>
        <div className="set-inline">
          {(['personal', 'project'] as const).map((k) => (
            <label key={k} className="field">
              {k === 'project' ? 'Project API Key' : 'Personal API Key'}
              <input type="password" autoComplete="new-password" className="input" maxLength={256} value={keys[k]}
                placeholder={state[k] ? t('settings.llm.keyKept') : undefined}
                onChange={(e) => setKeys({ ...keys, [k]: e.target.value })} />
            </label>
          ))}
        </div>
        <div className="set-inline">
          <button className="btn primary" disabled={busy || !(keys.project.trim() || keys.personal.trim())}>{t('common.actions.save')}</button>
          {(state.project || state.personal) && <button className="btn ghost" type="button" disabled={busy} onClick={() => void save('clear')}>{t('common.actions.clear')}</button>}
          {state.saved && <button className="btn ghost" type="button" disabled={busy} onClick={() => void save('reset')}>{t('settings.server.useDefault')}</button>}
        </div>
        <small>{t('common.fanart.settings')}</small>
      </Row>
    </form>
  )
}
