import { useEffect, useState, type FormEvent } from 'react'
import { api, type ScrobbleAccount } from '../../api/client'
import { confirmDialog } from '../../components/ConfirmDialog'
import { useT } from '../../i18n'
import { isDesktop } from '../../lib/desktop'
import { toast } from '../../store/ui'
import { Group, Row } from './parts'

const TOKEN_PAGE = 'https://listenbrainz.org/settings/'

/** The user's own accounts at services that collect what one listens to. */
export function ScrobblingSection() {
  const t = useT()
  const [account, setAccount] = useState<ScrobbleAccount>()
  const [token, setToken] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.scrobbling().then(setAccount, (e) => setError((e as Error).message))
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
  const link = (e: FormEvent) => {
    e.preventDefault()
    void run(async () => {
      setAccount(await api.linkListenBrainz(token.trim()))
      setToken('')
      toast(t('settings.scrobbling.done'), 'success')
    })
  }
  const unlink = async () => {
    const confirmLabel = t('settings.scrobbling.unlink')
    if (await confirmDialog(t('settings.scrobbling.unlinkConfirm'), { danger: true, confirmLabel })) void run(async () => setAccount(await api.unlinkListenBrainz()))
  }

  const linked = !!account?.name
  return (
    <>
      <Group>
        <Row label="ListenBrainz" hint={t('settings.scrobbling.intro')} />
        {linked && (
          <Row
            label={t('settings.scrobbling.linked', { name: account.name! })}
            hint={
              <>
                {t(account.refused ? 'settings.scrobbling.refused' : 'settings.scrobbling.linkedHint')}
                {!!account.waiting && ` ${t('settings.scrobbling.waiting', { count: account.waiting })}`}
              </>
            }
          >
            <button className="btn sm" disabled={busy} onClick={() => void unlink()}>
              {t('settings.scrobbling.unlink')}
            </button>
          </Row>
        )}
        {account && (!linked || account.refused) && (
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
        {error && (
          <div className="set-row">
            <div className="set-error" role="alert">
              {error}
            </div>
          </div>
        )}
      </Group>
      {!isDesktop && <p className="set-note">{t('settings.scrobbling.double')}</p>}
    </>
  )
}
