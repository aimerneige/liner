import { useState, type FormEvent } from 'react'
import { useT } from '../i18n'
import { desktopBridge } from '../lib/desktop'

/** Where the desktop client goes over to a Liner server somewhere else. */
export function ServerForm() {
  const t = useT()
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'unreachable' | 'notLiner'>()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(undefined)
    const wrong = await desktopBridge()?.useServer(address)
    // without an error, this window makes way for the server's
    if (!wrong) return
    setError(wrong)
    setBusy(false)
  }
  return (
    <form noValidate className="server-form" onSubmit={(e) => void submit(e)}>
      <div>
        <input
          className="input"
          inputMode="url"
          spellCheck={false}
          autoComplete="off"
          placeholder="http://192.168.1.10:8080"
          aria-label={t('desktop.server.address')}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
        <button className="btn" disabled={busy || !address.trim()}>
          {busy && <span className="spinner" />} {t('desktop.server.connect')}
        </button>
      </div>
      {error && (
        <p className="set-error" role="alert">
          {t(`desktop.server.${error}`)}
        </p>
      )}
    </form>
  )
}
