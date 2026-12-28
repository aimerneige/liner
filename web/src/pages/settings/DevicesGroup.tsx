import { LogOut, Monitor, Smartphone } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, type LoginSession } from '../../api/client'
import { confirmDialog } from '../../components/ConfirmDialog'
import { Disclosure } from '../../components/Disclosure'
import { useI18n } from '../../i18n'
import { describeUserAgent } from '../../lib/userAgent'
import { toast, useUI } from '../../store/ui'
import { Group, Row } from './parts'

/** Where the user is logged in, each with a way to log out there. */
export function DevicesGroup() {
  const { t, locale } = useI18n()
  const logout = useUI((s) => s.logout)
  const [sessions, setSessions] = useState<LoginSession[]>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.sessions().then(setSessions, (e) => setError((e as Error).message))
  }, [])

  const end = async (f: () => Promise<void>, keep: (s: LoginSession) => boolean) => {
    setBusy(true)
    try {
      await f()
      setSessions((list) => list!.filter(keep))
      toast(t('settings.account.deviceSignedOut'), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const endOthers = async () => {
    const confirmLabel = t('settings.account.signOutOthers')
    if (!(await confirmDialog(t('settings.account.signOutOthersConfirm'), { danger: true, confirmLabel }))) return
    void end(api.endOtherSessions, (s) => s.current)
  }
  const time = (s: string) => new Date(s).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
  const others = sessions?.filter((s) => !s.current) ?? []
  const row = (s: LoginSession) => {
    const device = describeUserAgent(s.userAgent)
    const name = device.name || t('settings.account.unknownDevice')
    const Icon = device.mobile ? Smartphone : Monitor
    return (
      <div className="set-user set-device" key={s.id}>
        <Icon size={20} aria-hidden />
        <div className="set-label">
          <div title={s.userAgent || undefined}>
            {name} {s.current && <span className="chip accent">{t('settings.account.thisDevice')}</span>}
          </div>
          <small>
            {t('settings.account.signedInAt', { time: time(s.createdAt) })}
            {!s.current && <> · {t('settings.account.lastSeenAt', { time: time(s.lastSeenAt) })}</>}
          </small>
        </div>
        <button
          className="btn sm"
          disabled={busy}
          aria-label={`${t('common.nav.logout')} (${name})`}
          onClick={() => void (s.current ? logout() : end(() => api.endSession(s.id), (x) => x.id !== s.id))}
        >
          <LogOut size={15} /> {t('common.nav.logout')}
        </button>
      </div>
    )
  }

  return (
    <Group title={t('settings.account.devices')}>
      {/* logging out here must not depend on the list */}
      {!sessions && (
        <Row label={t('settings.account.thisDevice')} hint={error}>
          <button className="btn sm" onClick={() => void logout()}>
            <LogOut size={15} /> {t('common.nav.logout')}
          </button>
        </Row>
      )}
      {sessions?.filter((s) => s.current).map(row)}
      {others.length > 1 ? (
        <Disclosure
          className="set-others"
          summary={`${t('settings.account.otherDevices')} (${others.length})`}
          action={
            <button className="btn sm" disabled={busy} onClick={() => void endOthers()}>
              <LogOut size={15} /> {t('settings.account.signOutOthers')}
            </button>
          }
        >
          {others.map(row)}
        </Disclosure>
      ) : (
        others.map(row)
      )}
    </Group>
  )
}
