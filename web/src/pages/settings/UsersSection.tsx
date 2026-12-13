import { useEffect, useState } from 'react'
import { api, type Role, type User } from '../../api/client'
import { Avatar } from '../../components/Avatar'
import { useI18n } from '../../i18n'
import { toast, useUI } from '../../store/ui'
import { Group } from './parts'

export function UsersSection() {
  const { t, locale } = useI18n()
  const me = useUI((s) => s.me)!
  const [users, setUsers] = useState<User[]>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')

  useEffect(() => {
    api.users().then(
      (r) => setUsers(r.users),
      (e) => setError((e as Error).message),
    )
  }, [])

  const setRole = async (u: User, role: Role) => {
    setBusy(u.username)
    try {
      const next = await api.setUserRole(u.username, role)
      setUsers((list) => list?.map((x) => (x.username === next.username ? next : x)))
      toast(t('common.actions.saved'), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy('')
    }
  }
  const access = (u: User) =>
    u.isAdmin ? t('settings.roles.admin') : u.canEdit ? t('settings.roles.editor') : t('settings.roles.readonly')

  if (error) return <div className="empty">{error}</div>
  return (
    <>
      <Group>
        {!users && <div className="skel" style={{ height: 120 }} />}
        {users?.map((u) => {
          const self = u.username.toLowerCase() === me.username.toLowerCase()
          return (
            <div key={u.username} className="set-user">
              <Avatar name={u.username} url={u.avatarUrl} size={38} />
              <div className="set-label">
                <div>
                  {u.username} {self && <span className="chip accent">{t('settings.users.you')}</span>}{' '}
                  <span className="chip">{access(u)}</span>
                </div>
                <small>{t('settings.users.lastLogin', { time: new Date(u.lastLoginAt).toLocaleString(locale) })}</small>
              </div>
              <select
                className="select"
                aria-label={t('settings.users.roleOf', { name: u.username })}
                title={self ? t('settings.users.selfHint') : undefined}
                value={u.role}
                disabled={self || busy === u.username}
                onChange={(e) => void setRole(u, e.target.value as Role)}
              >
                <option value="">{t('settings.users.followNavidrome')}</option>
                <option value="admin">{t('settings.roles.admin')}</option>
                <option value="readonly">{t('settings.roles.readonly')}</option>
              </select>
            </div>
          )
        })}
      </Group>
      <ul className="set-note">
        <li>{t('settings.users.adminDesc')}</li>
        <li>{t('settings.users.readonlyDesc')}</li>
        <li>{t('settings.users.followDesc')}</li>
        <li>{t('settings.users.accountsDesc')}</li>
      </ul>
    </>
  )
}
