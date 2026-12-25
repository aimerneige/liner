import { useState, type ChangeEvent, type FormEvent } from 'react'
import { api, ApiError, type LinkPreview, type NavidromeConnection, type ServerSettings } from '../../api/client'
import { useT } from '../../i18n'
import { confirmDialog } from '../../components/ConfirmDialog'
import { toast } from '../../store/ui'
import { PreviewTable } from './PreviewTable'
import { Group, Row } from './parts'
import { useServerSettings } from './serverSettings'

/** The Navidrome everyone listens to. */
export function NavidromeSection() {
  const { settings, setSettings, pending } = useServerSettings()
  if (!settings) return pending
  return (
    <Group>
      <NavidromeForm conn={settings.navidrome} onSaved={setSettings} />
    </Group>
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
    <form noValidate onSubmit={submit}>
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
