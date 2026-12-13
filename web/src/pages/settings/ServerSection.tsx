import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError, type NavidromeConnection, type ServerSettings } from '../../api/client'
import { useT } from '../../i18n'
import { toast, useUI } from '../../store/ui'
import { Group, Row, Switch } from './parts'

type BoolKey = 'netease' | 'artistImages' | 'albumCovers'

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

  const run = async (change: () => Promise<ServerSettings>) => {
    setBusy(true)
    setError('')
    try {
      onSaved(await change())
      toast(t('common.actions.saved'), 'success')
      // possibly another library: drop everything loaded from the previous one
      setTimeout(() => location.reload(), 900)
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined
      if (code === 'wrongCredentials') setError(t('settings.server.errors.wrongCredentials'))
      else if (code === 'unreachable') setError(t('settings.server.errors.unreachable', { error: (e as Error).message }))
      else setError((e as Error).message)
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void run(() => api.connectNavidrome({ url: url.trim(), username: username.trim(), password }))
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
            onChange={(e) => setUrl(e.target.value)}
          />
        </label>
        <div className="set-inline">
          <label className="field">
            {t('settings.server.username')}
            <input className="input" autoCapitalize="none" autoComplete="off" value={username} onChange={(e) => setUsername(e.target.value)} />
          </label>
          <label className="field">
            {t('settings.server.password')}
            <input
              className="input"
              type="password"
              autoComplete="new-password"
              placeholder={conn.username ? t('settings.server.passwordAgain') : undefined}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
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
            <button type="button" className="btn" disabled={busy} onClick={() => void run(api.resetNavidrome)}>
              {t('settings.server.useDefault')}
            </button>
          )}
        </div>
        <small>{t('settings.server.connectionNote')}</small>
      </Row>
    </form>
  )
}
