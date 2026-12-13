import { ImagePlus, LogOut, Trash2 } from 'lucide-react'
import { useRef, useState, type FormEvent } from 'react'
import { api, ApiError } from '../../api/client'
import { Avatar } from '../../components/Avatar'
import { useCropper } from '../../components/useCropper'
import { useT } from '../../i18n'
import { avatarBlob } from '../../lib/avatar'
import { readArtwork } from '../../packaging/readArtwork'
import { toast, useUI } from '../../store/ui'
import { Group, Row } from './parts'

export function AccountSection() {
  const t = useT()
  const me = useUI((s) => s.me)!
  const setMe = useUI((s) => s.setMe)
  const logout = useUI((s) => s.logout)
  const [busy, setBusy] = useState(false)
  const [crop, cropper] = useCropper()
  const input = useRef<HTMLInputElement>(null)

  const run = async (f: () => Promise<void>) => {
    setBusy(true)
    try {
      await f()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const upload = (file: File) =>
    run(async () => {
      const source = await readArtwork(file)
      const res = await crop({ source, name: file.name, profile: { width: 1, height: 1, round: false }, lockAspect: true })
      if (!res) return
      setMe(await api.uploadAvatar(await avatarBlob(res.source)))
      toast(t('settings.account.avatarUpdated'), 'success')
    })

  return (
    <>
      <Group>
        <div className="set-profile">
          <Avatar name={me.username} url={me.avatarUrl} size={84} />
          <div>
            <div className="set-profile-name">{me.username}</div>
            <div className="faint">
              {me.isAdmin ? t('settings.roles.admin') : t('settings.roles.readonly')}
            </div>
            <div className="set-buttons">
              <button className="btn sm" disabled={busy} onClick={() => input.current?.click()}>
                {busy ? <span className="spinner" /> : <ImagePlus size={15} />} {t('settings.account.uploadAvatar')}
              </button>
              {me.avatarUrl && (
                <button className="btn ghost sm" disabled={busy} onClick={() => void run(async () => setMe(await api.deleteAvatar()))}>
                  <Trash2 size={15} /> {t('settings.account.removeAvatar')}
                </button>
              )}
            </div>
          </div>
        </div>
      </Group>
      <Group>
        <PasswordForm />
        <Row label={t('settings.account.thisDevice')}>
          <button className="btn sm" onClick={() => void logout()}>
            <LogOut size={15} /> {t('common.nav.logout')}
          </button>
        </Row>
      </Group>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void upload(f)
        }}
      />
      {cropper}
    </>
  )
}

function PasswordForm() {
  const t = useT()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (next.length < 8) return setError(t('common.login.passwordRule'))
    if (next !== again) return setError(t('common.login.passwordMismatch'))
    setBusy(true)
    setError('')
    try {
      await api.changePassword(current, next)
      setCurrent('')
      setNext('')
      setAgain('')
      toast(t('settings.account.passwordChanged'), 'success')
    } catch (err) {
      const wrong = err instanceof ApiError && err.code === 'wrongPassword'
      setError(wrong ? t('settings.account.wrongPassword') : (err as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const field = (label: string, value: string, set: (v: string) => void, autoComplete: string) => (
    <input
      className="input"
      type="password"
      placeholder={label}
      aria-label={label}
      autoComplete={autoComplete}
      value={value}
      onChange={(e) => set(e.target.value)}
    />
  )

  return (
    <form onSubmit={(e) => void submit(e)}>
      <Row stacked label={t('settings.account.changePassword')} hint={t('settings.account.changePasswordHint')}>
        <div className="set-inline">
          {field(t('settings.account.currentPassword'), current, setCurrent, 'current-password')}
          {field(t('settings.account.newPassword'), next, setNext, 'new-password')}
          {field(t('common.login.passwordAgain'), again, setAgain, 'new-password')}
          <button className="btn" disabled={busy || !current || !next || !again}>
            {busy && <span className="spinner" />} {t('settings.account.changePassword')}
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
