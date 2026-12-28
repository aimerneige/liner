import { useEffect, useState, type ReactNode } from 'react'
import { api, type ServerSettings } from '../../api/client'
import { useT } from '../../i18n'
import { isDesktop } from '../../lib/desktop'
import { toast, useUI } from '../../store/ui'
import { Row, Switch } from './parts'

export type ServerSwitch = 'netease' | 'autoLyrics' | 'artistImages' | 'albumCovers' | 'musicbrainz' | 'vgmdb' | 'scanArchive' | 'collection'

/** The settings kept on the server, for the sections that each show a part of them. */
export function useServerSettings() {
  const [settings, setSettings] = useState<ServerSettings>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api.settings().then(setSettings, (e) => setError((e as Error).message))
  }, [])
  const save = async (change: () => Promise<ServerSettings>) => {
    setBusy(true)
    try {
      setSettings(await change())
      void useUI.getState().refreshMe()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  return {
    settings,
    setSettings,
    busy,
    save,
    /** shown until the settings are there */
    pending: error ? <div className="empty">{error}</div> : <div className="skel" style={{ height: 160 }} />,
  }
}

/** A switch of the server, with a way back to its default. */
export function ServerToggle({ name, label, hint, settings, busy, save }: {
  name: ServerSwitch
  label: string
  hint: ReactNode
  settings: ServerSettings
  busy: boolean
  save: (change: () => Promise<ServerSettings>) => Promise<void>
}) {
  const t = useT()
  const s = settings[name]
  const set = (value: boolean | null) => void save(() => api.saveSwitch(name, value))
  return (
    <Row
      label={label}
      hint={
        <>
          {hint}
          {s.saved && (
            <button className="set-link" disabled={busy} onClick={() => set(null)}>
              {t('settings.server.useDefaultOf', { value: s.default ? t('settings.server.on') : t('settings.server.off') })}
            </button>
          )}
        </>
      }
    >
      <Switch label={label} on={s.value} disabled={busy} onChange={set} />
    </Row>
  )
}

/** Where the switches get their value; the desktop client has no environment to speak of. */
export function PrecedenceNote() {
  const t = useT()
  return isDesktop ? null : <p className="set-note">{t('settings.server.precedence')}</p>
}
