import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { api, ApiError, type LinkPreview, type NavidromeConnection, type ServerSettings } from '../../api/client'
import { useT } from '../../i18n'
import { confirmDialog } from '../../components/ConfirmDialog'
import { toast, useUI } from '../../store/ui'
import { LLMForm } from './LLMForm'
import { PreviewTable } from './PreviewTable'
import { Group, Row, Switch } from './parts'

type BoolKey = 'netease' | 'artistImages' | 'albumCovers' | 'musicbrainz' | 'vgmdb'

export function ServerSection() {
  const t = useT()
  const [settings, setSettings] = useState<ServerSettings>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState<BoolKey | null>(null)

  useEffect(() => {
    api.settings().then(setSettings, (e) => setError((e as Error).message))
  }, [])

  if (error) return <div className="empty">{error}</div>
  if (!settings) return <div className="skel" style={{ height: 160 }} />

  const save = async (key: BoolKey, value: boolean | null) => {
    setBusy(key)
    try {
      setSettings(await api.saveSwitch(key, value))
      void useUI.getState().refreshMe()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(null)
    }
  }
  const toggle = (key: BoolKey, label: string, hint: string) => {
    const s = settings[key]
    return (
      <Row
        label={label}
        hint={
          <>
            {hint}
            {s.saved && (
              <button className="set-link" disabled={!!busy} onClick={() => void save(key, null)}>
                {t('settings.server.useDefaultOf', { value: s.default ? t('settings.server.on') : t('settings.server.off') })}
              </button>
            )}
          </>
        }
      >
        <Switch label={label} on={s.value} disabled={!!busy} onChange={(v) => void save(key, v)} />
      </Row>
    )
  }

  return (
    <>
      <Group title="Navidrome">
        <NavidromeForm conn={settings.navidrome} onSaved={setSettings} />
      </Group>
      <Group title={t('settings.server.online')}>
        {toggle('netease', t('settings.server.netease'), t('settings.server.neteaseHint'))}
        {toggle('artistImages', t('settings.server.artistImages'), t('settings.server.artistImagesHint'))}
        {toggle('albumCovers', t('settings.server.albumCovers'), t('settings.server.albumCoversHint'))}
        {toggle('musicbrainz', 'MusicBrainz', t('settings.server.musicbrainzHint'))}
        {toggle('vgmdb', 'VGMdb', t('settings.server.vgmdbHint'))}
      </Group>
      <Group title="Fanart.tv">
        <FanartForm settings={settings} onSaved={setSettings} />
      </Group>
      <Group title={t('settings.llm.group')}>
        <LLMForm llm={settings.llm} onSaved={setSettings} />
      </Group>
      <p className="set-note">{t('settings.server.precedence')}</p>
    </>
  )
}

function NavidromeForm({ conn, onSaved }: { conn: NavidromeConnection; onSaved: (s: ServerSettings) => void }) {
  const t = useT()
  const [url, setUrl] = useState(conn.url)
  const [username, setUsername] = useState(conn.username)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = { url: url.trim(), username: username.trim(), password }
  const edit = (set: (v: string) => void) => (e: ChangeEvent<HTMLInputElement>) => set(e.target.value)

  const run = async (change: () => Promise<ServerSettings>) => {
    setBusy(true)
    setError('')
    try {
      onSaved(await change())
      toast(t('common.actions.saved'), 'success')
      // possibly another library: drop everything loaded from the previous one
      setTimeout(() => location.reload(), 900)
    } catch (e) {
      setError(connectionError(e as Error))
      setBusy(false)
    }
  }
  const connectionError = (e: Error) => {
    const code = e instanceof ApiError ? e.code : undefined
    if (code === 'wrongCredentials') return t('settings.server.errors.wrongCredentials')
    if (code === 'unreachable') return t('settings.server.errors.unreachable', { error: e.message })
    return e.message
  }
  const same = (a: string, user: string) => a.replace(/\/+$/, '') === conn.url && user === conn.username

  /** Another library is about to take over: tell what becomes of Liner's data, and ask. */
  const warn = async (look: () => Promise<LinkPreview>, change: () => Promise<ServerSettings>, title: string) => {
    setBusy(true)
    setError('')
    let preview: LinkPreview | string | undefined
    try {
      const p = await look()
      const total = [p.albums, p.songs, p.artists].reduce((n, x) => n + x.same + x.linked + x.review + x.missing, 0)
      if (total) preview = p // without data yet, there is no table to show
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined
      if (code === 'wrongCredentials' || code === 'unreachable') {
        setError(connectionError(e as Error))
        setBusy(false)
        return
      }
      if (code === 'scanning') preview = t('settings.library.preview.scanning')
      else if (code === 'empty') preview = t('settings.library.preview.empty')
      else preview = t('settings.library.preview.failed', { error: (e as Error).message })
    }
    setBusy(false)
    const ok = await confirmDialog(t('settings.server.switchWarning'), {
      title,
      danger: true,
      confirmLabel: t('settings.library.preview.confirm'),
      detail: preview && <PreviewTable preview={preview} />,
    })
    if (ok) void run(change)
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!conn.username || same(input.url, input.username)) void run(() => api.connectNavidrome(input))
    else void warn(() => api.previewNavidrome(input), () => api.connectNavidrome(input), t('settings.server.switchTitle', { url: input.url }))
  }
  const reset = () => {
    if (same(conn.defaultUrl, conn.defaultUsername)) void run(api.resetNavidrome)
    else void warn(api.previewDefaultNavidrome, api.resetNavidrome, t('settings.server.resetTitle', { url: conn.defaultUrl }))
  }
  const hint = conn.saved
    ? t('settings.server.fromSettings', { url: conn.defaultUrl })
    : conn.username
      ? t('settings.server.fromEnv')
      : t('settings.server.notConnected')

  return (
    <form onSubmit={submit}>
      <Row stacked label={t('settings.server.connection')} hint={hint}>
        <label className="field">
          {t('settings.server.address')}
          <input
            className="input"
            inputMode="url"
            spellCheck={false}
            autoCapitalize="none"
            autoComplete="off"
            placeholder="http://navidrome:4533"
            value={url}
            onChange={edit(setUrl)}
          />
        </label>
        <div className="set-inline">
          <label className="field">
            {t('settings.server.username')}
            <input className="input" autoCapitalize="none" autoComplete="off" value={username} onChange={edit(setUsername)} />
          </label>
          <label className="field">
            {t('settings.server.password')}
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              placeholder={conn.username ? t('settings.server.passwordAgain') : undefined}
              value={password}
              onChange={edit(setPassword)}
            />
          </label>
        </div>
        {error && (
          <div className="set-error" role="alert">
            {error}
          </div>
        )}
        <div className="set-inline">
          <button className="btn primary" disabled={busy || !url.trim() || !username.trim() || !password}>
            {busy && <span className="spinner" />} {t('settings.server.testAndSave')}
          </button>
          {conn.saved && (
            <button type="button" className="btn" disabled={busy} onClick={reset}>
              {t('settings.server.useDefault')}
            </button>
          )}
        </div>
        <small>{t('settings.server.connectionNote')}</small>
      </Row>
    </form>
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
    <form className="llm-form" onSubmit={(e) => { e.preventDefault(); void save('save') }}>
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
