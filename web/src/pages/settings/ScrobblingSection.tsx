import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { api, ApiError, type ScrobbleAccount, type ScrobbleAccounts } from '../../api/client'
import { confirmDialog } from '../../components/ConfirmDialog'
import { useT } from '../../i18n'
import { isDesktop } from '../../lib/desktop'
import { toast, useUI } from '../../store/ui'
import { Group, Row } from './parts'

const TOKEN_PAGE = 'https://listenbrainz.org/settings/'
const KEY_PAGE = 'https://www.last.fm/api/account/create'
const NAMES: Record<keyof ScrobbleAccounts, string> = { listenbrainz: 'ListenBrainz', lastfm: 'Last.fm' }

interface ServiceProps {
  accounts: ScrobbleAccounts
  onChange: (a: ScrobbleAccounts) => void
}

/** The user's own accounts at services that collect what one listens to. */
export function ScrobblingSection() {
  const t = useT()
  const [accounts, setAccounts] = useState<ScrobbleAccounts>()
  const [error, setError] = useState('')

  useEffect(() => {
    api.scrobbling().then(setAccounts, (e) => setError((e as Error).message))
  }, [])

  if (!accounts) return error ? <div className="empty">{error}</div> : <div className="skel" style={{ height: 160 }} />
  return (
    <>
      <ListenBrainz accounts={accounts} onChange={setAccounts} />
      <LastFM accounts={accounts} onChange={setAccounts} />
      {!isDesktop && <p className="set-note">{t('settings.scrobbling.double')}</p>}
    </>
  )
}

/** Runs one request at a time and keeps what went wrong with the last. */
function useAction() {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const run = useCallback(async (f: () => Promise<void>, ignore?: string) => {
    if (running.current) return
    running.current = true
    setBusy(true)
    setError('')
    try {
      await f()
    } catch (e) {
      if (!(ignore && e instanceof ApiError && e.code === ignore)) setError((e as Error).message)
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [])
  return { busy, error, run }
}

function ErrorRow({ error }: { error: string }) {
  if (!error) return null
  return (
    <div className="set-row">
      <div className="set-error" role="alert">
        {error}
      </div>
    </div>
  )
}

/** The account that is linked, and the way to unlink it. */
function Linked({ service, account, refused, busy, run, onChange }: {
  service: keyof ScrobbleAccounts
  account: ScrobbleAccount
  /** what to do when it has to be linked again */
  refused: ReactNode
  busy: boolean
  run: ReturnType<typeof useAction>['run']
  onChange: (a: ScrobbleAccounts) => void
}) {
  const t = useT()
  if (!account.name) return null
  const unlink = async () => {
    const confirmLabel = t('settings.scrobbling.unlink')
    if (await confirmDialog(t('settings.scrobbling.unlinkConfirm', { service: NAMES[service] }), { danger: true, confirmLabel }))
      void run(async () => onChange(await api.unlinkScrobbling(service)))
  }
  return (
    <Row
      label={t('settings.scrobbling.linked', { name: account.name })}
      hint={
        <>
          {account.refused ? refused : t('settings.scrobbling.linkedHint')}
          {!!account.waiting && ` ${t('settings.scrobbling.waiting', { count: account.waiting })}`}
        </>
      }
    >
      <button className="btn sm" disabled={busy} onClick={() => void unlink()}>
        {t('settings.scrobbling.unlink')}
      </button>
    </Row>
  )
}

function ListenBrainz({ accounts, onChange }: ServiceProps) {
  const t = useT()
  const account = accounts.listenbrainz
  const [token, setToken] = useState('')
  const { busy, error, run } = useAction()
  const link = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      onChange(await api.linkListenBrainz(token.trim()))
      setToken('')
      toast(t('settings.scrobbling.done', { service: NAMES.listenbrainz }), 'success')
    })
  }
  return (
    <Group>
      <Row label={NAMES.listenbrainz} hint={t('settings.scrobbling.intro', { service: NAMES.listenbrainz })} />
      <Linked service="listenbrainz" account={account} refused={t('settings.scrobbling.refused')} busy={busy} run={run} onChange={onChange} />
      {(!account.name || account.refused) && (
        <form noValidate onSubmit={link}>
          <Row
            stacked
            label={t('settings.scrobbling.token')}
            hint={
              <>
                {t('settings.scrobbling.tokenHint')}{' '}
                <a href={TOKEN_PAGE} target="_blank" rel="noreferrer">
                  listenbrainz.org
                </a>
              </>
            }
          >
            <div className="set-inline">
              <input
                className="input"
                type="password"
                autoComplete="off"
                aria-label={t('settings.scrobbling.token')}
                value={token}
                onChange={(e) => setToken(e.target.value)}
              />
              <button className="btn" disabled={busy || !token.trim()}>
                {busy && <span className="spinner" />} {t('settings.scrobbling.link')}
              </button>
            </div>
          </Row>
        </form>
      )}
      <ErrorRow error={error} />
    </Group>
  )
}

function LastFM({ accounts, onChange }: ServiceProps) {
  const t = useT()
  const isAdmin = useUI((s) => !!s.me?.isAdmin)
  const account = accounts.lastfm
  const { busy, error, run } = useAction()
  /** asked for at Last.fm, waiting for the user to allow it there */
  const [asked, setAsked] = useState<{ token: string; url: string }>()
  const [opened, setOpened] = useState(false)

  const ask = () =>
    void run(async () => {
      setOpened(false)
      setAsked(await api.askLastFM())
    })
  const finish = useCallback(
    (quiet: boolean) => {
      if (!asked) return
      void run(async () => {
        try {
          onChange(await api.linkLastFM(asked.token))
        } catch (e) {
          if (e instanceof ApiError && e.code === 'lastfmExpired') setAsked(undefined)
          throw e
        }
        setAsked(undefined)
        toast(t('settings.scrobbling.done', { service: NAMES.lastfm }), 'success')
      }, quiet ? 'lastfmNotAllowed' : undefined)
    },
    [asked, onChange, run, t],
  )
  // back from the page at Last.fm: most likely it is done
  useEffect(() => {
    if (!asked || !opened) return
    const back = () => finish(true)
    window.addEventListener('focus', back)
    return () => window.removeEventListener('focus', back)
  }, [asked, opened, finish])

  return (
    <Group>
      <Row label={NAMES.lastfm} hint={t('settings.scrobbling.intro', { service: NAMES.lastfm })} />
      {isAdmin && <LastFMKeys ready={!!account.ready} onChange={(a) => { setAsked(undefined); onChange(a) }} />}
      {!isAdmin && !account.ready && <Row label="API key" hint={t('settings.scrobbling.keysMissing')} />}
      <Linked service="lastfm" account={account} refused={t('settings.scrobbling.relink')} busy={busy} run={run} onChange={onChange} />
      {account.ready && (!account.name || account.refused) && (
        <Row label={t('settings.scrobbling.account')} hint={t(asked ? 'settings.scrobbling.allowHint' : 'settings.scrobbling.accountHint')}>
          {asked ? (
            <div className="set-inline">
              <a className={'btn sm' + (opened ? '' : ' primary')} href={asked.url} target="_blank" rel="noreferrer" onClick={() => setOpened(true)}>
                {t('settings.scrobbling.allow')}
              </a>
              <button className={'btn sm' + (opened ? ' primary' : '')} disabled={busy} onClick={() => finish(false)}>
                {busy && <span className="spinner" />} {t('settings.scrobbling.finish')}
              </button>
            </div>
          ) : (
            <button className="btn sm" disabled={busy} onClick={ask}>
              {busy && <span className="spinner" />} {t('settings.scrobbling.link')}
            </button>
          )}
        </Row>
      )}
      <ErrorRow error={error} />
    </Group>
  )
}

/** The API key at Last.fm, which an administrator applies for once. */
function LastFMKeys({ ready, onChange }: { ready: boolean; onChange: (a: ScrobbleAccounts) => void }) {
  const t = useT()
  const { busy, error, run } = useAction()
  const [open, setOpen] = useState(false)
  const [key, setKey] = useState('')
  const [secret, setSecret] = useState('')

  const close = () => {
    setOpen(false)
    setKey('')
    setSecret('')
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      onChange(await api.saveLastFMKeys(key.trim(), secret.trim()))
      close()
      toast(t('common.actions.saved'), 'success')
    })
  }
  const clear = async () => {
    const confirmLabel = t('common.actions.clear')
    if (await confirmDialog(t('settings.scrobbling.keysClearConfirm'), { danger: true, confirmLabel })) void run(async () => onChange(await api.clearLastFMKeys()))
  }

  const shared = !isDesktop && ` ${t('settings.scrobbling.keysShared')}`
  if (ready && !open)
    return (
      <>
        <Row label="API key" hint={<>{t('settings.scrobbling.keysSaved')}{shared}</>}>
          <div className="set-inline">
            <button className="btn sm" disabled={busy} onClick={() => setOpen(true)}>
              {t('settings.scrobbling.keysChange')}
            </button>
            <button className="btn sm ghost" disabled={busy} onClick={() => void clear()}>
              {t('common.actions.clear')}
            </button>
          </div>
        </Row>
        <ErrorRow error={error} />
      </>
    )
  return (
    <>
      <form noValidate onSubmit={save}>
        <Row
          stacked
          label={
            <a href={KEY_PAGE} target="_blank" rel="noreferrer">
              {t('settings.scrobbling.keysApply')} ↗
            </a>
          }
          hint={<>{t('settings.scrobbling.keysHint')}{shared}</>}
        >
          <div className="set-inline">
            <label className="field">
              API key
              <input className="input" autoComplete="off" spellCheck={false} maxLength={191} value={key} onChange={(e) => setKey(e.target.value)} />
            </label>
            <label className="field">
              Shared secret
              <input className="input" type="password" autoComplete="new-password" maxLength={191} value={secret} onChange={(e) => setSecret(e.target.value)} />
            </label>
          </div>
          <div className="set-inline">
            <button className="btn" disabled={busy || !key.trim() || !secret.trim()}>
              {busy && <span className="spinner" />} {t('common.actions.save')}
            </button>
            {ready && (
              <button className="btn ghost" type="button" disabled={busy} onClick={close}>
                {t('common.actions.cancel')}
              </button>
            )}
          </div>
        </Row>
      </form>
      <ErrorRow error={error} />
    </>
  )
}
