import { KeyRound, Trash2, UserPlus } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError, type Role, type User } from '../../api/client'
import { Avatar } from '../../components/Avatar'
import { useI18n, useT } from '../../i18n'
import { toast, useUI } from '../../store/ui'
import { Group, Row } from './parts'
import { Select } from '../../components/Select'
import { confirmDialog } from '../../components/ConfirmDialog'

export function UsersSection() {
  const t = useT()
  const me = useUI((s) => s.me)!
  const [users, setUsers] = useState<User[]>()
  const [error, setError] = useState('')

  useEffect(() => {
    api.users().then(
      (r) => setUsers(r.users),
      (e) => setError((e as Error).message),
    )
  }, [])

  if (error) return <div className="empty">{error}</div>
  if (!users) return <div className="skel" style={{ height: 160 }} />
  return (
    <>
      <Group>
        {users.map((u) => (
          <UserRow
            key={u.username}
            user={u}
            self={u.username === me.username}
            onChanged={(next) =>
              setUsers((list) => list!.flatMap((x) => (x.username !== u.username ? [x] : next ? [next] : [])))
            }
          />
        ))}
      </Group>
      <Group>
        <AddUser onAdded={(u) => setUsers((list) => [...list!, u])} />
      </Group>
      <ul className="set-note">
        <li>{t('settings.users.adminDesc')}</li>
        <li>{t('settings.users.readonlyDesc')}</li>
      </ul>
    </>
  )
}

function RoleSelect({ value, label, disabled, title, onChange }: { value: Role; label: string; disabled?: boolean; title?: string; onChange: (r: Role) => void }) {
  const t = useT()
  return (
    <Select
      aria-label={label}
      title={title}
      value={value}
      disabled={disabled}
      onChange={onChange}
      options={[
        { value: 'readonly', label: t('settings.roles.readonly') },
        { value: 'admin', label: t('settings.roles.admin') },
      ]}
    />
  )
}

function UserRow({ user: u, self, onChanged }: { user: User; self: boolean; onChanged: (next: User | null) => void }) {
  const { t, locale } = useI18n()
  const [busy, setBusy] = useState(false)
  // null: the password field is closed
  const [password, setPassword] = useState<string | null>(null)

  const run = async (f: () => Promise<User | null>, done: string) => {
    setBusy(true)
    try {
      onChanged(await f())
      setPassword(null)
      toast(done, 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (password!.length < 8) return toast(t('common.login.passwordRule'), 'error')
    void run(() => api.updateUser(u.username, { password: password! }), t('settings.users.passwordReset'))
  }
  const remove = async () => {
    if (!(await confirmDialog(t('settings.users.removeConfirm', { name: u.username }), { danger: true }))) return
    void run(() => api.deleteUser(u.username).then(() => null), t('common.actions.deleted'))
  }
  const passwordLabel = t('settings.users.newPasswordFor', { name: u.username })

  return (
    <div className="set-user">
      <Avatar name={u.username} url={u.avatarUrl} size={38} />
      <div className="set-label">
        <div>
          {u.username} {self && <span className="chip accent">{t('settings.users.you')}</span>}
        </div>
        <small>
          {!u.hasPassword
            ? t('settings.users.noPassword')
            : u.lastLoginAt
              ? t('settings.users.lastLogin', { time: new Date(u.lastLoginAt).toLocaleString(locale) })
              : t('settings.users.neverLoggedIn')}
        </small>
      </div>
      <RoleSelect
        label={t('settings.users.roleOf', { name: u.username })}
        title={self ? t('settings.users.selfHint') : undefined}
        value={u.role}
        disabled={self || busy}
        onChange={(role) => void run(() => api.updateUser(u.username, { role }), t('common.actions.saved'))}
      />
      {!self && (
        <div className="set-user-acts">
          <button
            className="icon-btn sm"
            disabled={busy}
            title={t('settings.users.resetPassword')}
            aria-label={t('settings.users.resetPassword')}
            onClick={() => setPassword((p) => (p === null ? '' : null))}
          >
            <KeyRound size={16} />
          </button>
          <button className="icon-btn sm" disabled={busy} title={t('settings.users.remove')} aria-label={t('settings.users.remove')} onClick={remove}>
            <Trash2 size={16} />
          </button>
        </div>
      )}
      {password !== null && (
        <form noValidate className="set-inline set-user-password" onSubmit={submit}>
          <input
            className="input"
            type="password"
            autoFocus
            autoComplete="new-password"
            placeholder={passwordLabel}
            aria-label={passwordLabel}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <button className="btn" disabled={busy || !password}>
            {t('common.actions.save')}
          </button>
        </form>
      )}
    </div>
  )
}

function AddUser({ onAdded }: { onAdded: (u: User) => void }) {
  const t = useT()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>('readonly')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (password.length < 8) return setError(t('common.login.passwordRule'))
    setBusy(true)
    setError('')
    try {
      const u = await api.createUser({ username: username.trim(), password, role })
      onAdded(u)
      setUsername('')
      setPassword('')
      setRole('readonly')
      toast(t('settings.users.added', { name: u.username }), 'success')
    } catch (err) {
      const taken = err instanceof ApiError && err.code === 'userExists'
      setError(taken ? t('settings.users.taken') : (err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form noValidate onSubmit={(e) => void submit(e)}>
      <Row stacked label={t('settings.users.add')}>
        <div className="set-inline">
          <input
            className="input"
            autoCapitalize="none"
            autoComplete="off"
            placeholder={t('common.login.username')}
            aria-label={t('common.login.username')}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
          />
          <input
            className="input"
            type="password"
            autoComplete="new-password"
            placeholder={t('common.login.password')}
            aria-label={t('common.login.password')}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <RoleSelect label={t('settings.users.role')} value={role} onChange={setRole} />
          <button className="btn primary" disabled={busy || !username.trim() || !password}>
            {busy ? <span className="spinner" /> : <UserPlus size={16} />} {t('settings.users.add')}
          </button>
        </div>
        {error && (
          <div className="set-error" role="alert">
            {error}
          </div>
        )}
      </Row>
    </form>
  )
}
