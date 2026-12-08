import { motion } from 'motion/react'
import { LogIn } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api/client'
import { Disc } from '../components/Disc'
import { useUI } from '../store/ui'

export default function LoginPage() {
  const setMe = useUI((s) => s.setMe)
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      setMe(await api.login(username, password))
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <motion.div className="login" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, scale: 1.04 }} transition={{ duration: 0.5 }}>
      <div className="login-glow" />
      <motion.div
        className="login-disc"
        initial={{ x: -120, rotate: -90, opacity: 0 }}
        animate={{ x: 0, rotate: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 60, damping: 14, delay: 0.1 }}
      >
        <Disc size={420} spinning rpm={busy ? 120 : 12} />
      </motion.div>
      <motion.form
        className="login-card"
        onSubmit={submit}
        initial={{ y: 30, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={{ type: 'spring', stiffness: 120, damping: 18, delay: 0.25 }}
      >
        <div className="brand" style={{ padding: 0, fontSize: 40 }}>
          Liner
        </div>
        <p className="muted" style={{ margin: '4px 0 26px' }}>
          使用你的 Navidrome 账号登录
        </p>
        <label className="field">
          用户名
          <input className="input" autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} />
        </label>
        <label className="field" style={{ marginTop: 14 }}>
          密码
          <input
            className="input"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <motion.div
          className="login-error"
          animate={error ? { height: 'auto', opacity: 1, x: [0, -8, 8, -5, 5, 0] } : { height: 0, opacity: 0 }}
          transition={{ duration: 0.4 }}
        >
          {error}
        </motion.div>
        <button className="btn primary" style={{ width: '100%', height: 44, marginTop: 18 }} disabled={busy || !username || !password}>
          {busy ? <span className="spinner" /> : <LogIn size={17} />} 登录
        </button>
      </motion.form>
    </motion.div>
  )
}
