import { Copy, KeyRound, Trash2, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, type ApiToken, type TokenScope } from '../../api/client'
import { confirmDialog } from '../../components/ConfirmDialog'
import { useI18n } from '../../i18n'
import { toast } from '../../store/ui'
import { Group, Row } from './parts'

const SCOPES = [
  ['library', 'settings.account.scopeLibrary'],
  ['history', 'settings.account.scopeHistory'],
  ['playback', 'settings.account.scopePlayback'],
  ['control', 'settings.account.scopeControl'],
] as const satisfies readonly (readonly [TokenScope, string])[]

/** The user's tokens for the public API. */
export function TokensGroup() {
  const { t, locale } = useI18n()
  const [tokens, setTokens] = useState<ApiToken[]>()
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState<TokenScope[]>(['library', 'playback'])
  /** just created: shown until closed, and never again */
  const [created, setCreated] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const shown = useRef<HTMLInputElement>(null)

  useEffect(() => {
    api.tokens().then(setTokens, (e) => setError((e as Error).message))
  }, [])

  const run = async (f: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try {
      await f()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const create = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      const { token, info } = await api.createToken(name.trim(), scopes)
      setCreated(token)
      setName('')
      setTokens((list) => [info, ...(list ?? [])])
    })
  }
  const remove = async (k: ApiToken) => {
    if (!(await confirmDialog(t('settings.account.deleteTokenConfirm', { name: k.name }), { danger: true, confirmLabel: t('common.actions.delete') }))) return
    void run(async () => {
      await api.deleteToken(k.id)
      setTokens((list) => list?.filter((x) => x.id !== k.id))
      setCreated('')
      toast(t('settings.account.tokenDeleted'), 'success')
    })
  }
  const copy = async () => {
    shown.current?.select()
    try {
      await navigator.clipboard.writeText(created)
      toast(t('settings.account.tokenCopied'), 'success')
    } catch {
      /* no clipboard (a plain-HTTP LAN address): the token is selected to copy */
    }
  }
  const time = (s: string) => new Date(s).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
  // controlling includes seeing what plays
  const has = (s: TokenScope) => scopes.includes(s) || (s === 'playback' && scopes.includes('control'))
  const nameLabel = t('settings.account.tokenName')

  return (
    <Group title={t('settings.account.apiTokens')}>
      <form noValidate onSubmit={create}>
        <Row stacked label={t('settings.account.createToken')} hint={t('settings.account.apiTokensHint')}>
          <div className="set-inline">
            <input className="input" placeholder={nameLabel} aria-label={nameLabel} maxLength={60} autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn" disabled={busy || !name.trim() || !scopes.length}>
              {busy && <span className="spinner" />} {t('settings.account.createToken')}
            </button>
          </div>
          <div className="set-scopes">
            {SCOPES.map(([s, label]) => (
              <label key={s}>
                <input
                  type="checkbox"
                  checked={has(s)}
                  disabled={s === 'playback' && scopes.includes('control')}
                  onChange={(e) => setScopes((list) => (e.target.checked ? [...list, s] : list.filter((x) => x !== s)))}
                />
                {t(label)}
              </label>
            ))}
          </div>
          {error && (
            <div className="set-error" role="alert">
              {error}
            </div>
          )}
        </Row>
      </form>
      {created && (
        <Row stacked label={t('settings.account.tokenOnce')}>
          <div className="set-inline">
            <input ref={shown} className="input set-token" readOnly aria-label={t('settings.account.apiTokens')} value={created} onFocus={(e) => e.target.select()} />
            <button className="btn" onClick={() => void copy()}>
              <Copy size={15} /> {t('settings.account.copyToken')}
            </button>
            <button className="btn ghost" onClick={() => setCreated('')}>
              <X size={15} /> {t('common.actions.close')}
            </button>
          </div>
        </Row>
      )}
      {tokens?.map((k) => (
        <div className="set-user set-device" key={k.id}>
          <KeyRound size={20} aria-hidden />
          <div className="set-label">
            <div>{k.name}</div>
            <small>{SCOPES.filter(([s]) => k.scopes.includes(s)).map(([, label]) => t(label)).join(' · ')}</small>
            <small>
              {t('settings.account.tokenCreatedAt', { time: time(k.createdAt) })} ·{' '}
              {k.lastUsedAt ? t('settings.account.lastSeenAt', { time: time(k.lastUsedAt) }) : t('settings.account.tokenNeverUsed')}
            </small>
          </div>
          <button className="btn sm" disabled={busy} aria-label={`${t('common.actions.delete')} (${k.name})`} onClick={() => void remove(k)}>
            <Trash2 size={15} /> {t('common.actions.delete')}
          </button>
        </div>
      ))}
    </Group>
  )
}
