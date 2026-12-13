import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError, type ServerSettings } from '../../api/client'
import { useT } from '../../i18n'
import { toast, useUI } from '../../store/ui'
import { Group, Row, Switch } from './parts'

type BoolKey = 'netease' | 'artistImages'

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
      setSettings(await api.saveSetting(key, value))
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
        <NavidromeForm setting={settings.navidromeUrl} onSaved={setSettings} />
      </Group>
      <Group title={t('settings.server.online')}>
        {toggle('netease', t('settings.server.netease'), t('settings.server.neteaseHint'))}
        {toggle('artistImages', t('settings.server.artistImages'), t('settings.server.artistImagesHint'))}
      </Group>
      <p className="set-note">{t('settings.server.precedence')}</p>
    </>
  )
}

function NavidromeForm({ setting, onSaved }: { setting: ServerSettings['navidromeUrl']; onSaved: (s: ServerSettings) => void }) {
  const t = useT()
  const [url, setUrl] = useState(setting.value)
  // asked for only when the current login does not work on the new server
  const [account, setAccount] = useState<{ username: string; password: string } | null>(null)
  // null: going back to the environment's address
  const [pending, setPending] = useState<string | null>(setting.value)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const save = async (value: string | null, login = account) => {
    setBusy(true)
    setPending(value)
    setError('')
    try {
      const next = await api.saveSetting('navidromeUrl', value, login ?? undefined)
      onSaved(next)
      setUrl(next.navidromeUrl.value)
      setAccount(null)
      toast(t('common.actions.saved'), 'success')
      // another library: drop everything loaded from the previous one
      if (next.navidromeUrl.value !== setting.value) setTimeout(() => location.reload(), 900)
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined
      if (code === 'needCredentials' || code === 'wrongCredentials' || code === 'notAdmin') {
        setAccount((a) => a ?? { username: '', password: '' })
        setError(t(`settings.server.errors.${code}`))
      } else if (code === 'unreachable') setError(t('settings.server.errors.unreachable', { error: (e as Error).message }))
      else setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    void save(account ? pending : url.trim())
  }

  return (
    <form onSubmit={submit}>
      <Row
        stacked
        label={t('settings.server.address')}
        hint={setting.saved ? t('settings.server.addressSaved', { value: setting.default }) : t('settings.server.addressFromEnv')}
      >
        <div className="set-inline">
          <input
            className="input"
            type="text"
            inputMode="url"
            spellCheck={false}
            autoCapitalize="none"
            autoComplete="off"
            aria-label={t('settings.server.address')}
            placeholder="http://navidrome:4533"
            value={url}
            disabled={busy}
            onChange={(e) => {
              setUrl(e.target.value)
              setAccount(null)
              setError('')
            }}
          />
          {!account && (
            <button className="btn primary" disabled={busy || !url.trim() || url.trim() === setting.value}>
              {busy && <span className="spinner" />} {t('settings.server.testAndSave')}
            </button>
          )}
          {!account && setting.saved && (
            <button type="button" className="btn" disabled={busy} onClick={() => void save(null)}>
              {t('settings.server.useDefault')}
            </button>
          )}
        </div>
        {error && (
          <div className="set-error" role="alert">
            {error}
          </div>
        )}
        {account && (
          <div className="set-inline">
            <input
              className="input"
              autoFocus
              autoComplete="off"
              placeholder={t('common.login.username')}
              aria-label={t('common.login.username')}
              value={account.username}
              onChange={(e) => setAccount({ ...account, username: e.target.value })}
            />
            <input
              className="input"
              type="password"
              autoComplete="off"
              placeholder={t('common.login.password')}
              aria-label={t('common.login.password')}
              value={account.password}
              onChange={(e) => setAccount({ ...account, password: e.target.value })}
            />
            <button className="btn primary" disabled={busy || !account.username.trim() || !account.password}>
              {busy && <span className="spinner" />} {t('settings.server.testAndSave')}
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                setAccount(null)
                setError('')
                setUrl(setting.value)
              }}
            >
              {t('common.actions.cancel')}
            </button>
          </div>
        )}
        <small className="faint">{t('settings.server.switchWarning')}</small>
      </Row>
    </form>
  )
}
