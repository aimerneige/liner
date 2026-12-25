import { motion } from 'motion/react'
import { ArrowDownToLine, ArrowUpFromLine, Check, Monitor, Pause, Pencil, Play, SkipBack, SkipForward, Smartphone, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { api, type DeviceCommand, type PlayingDevice } from '../api/client'
import { useT } from '../i18n'
import { useDevices, useWatchDevices } from '../lib/remote'
import { usePlayer } from '../store/player'
import { toast } from '../store/ui'
import { Bars } from './QueuePanel'
import { Range } from './Range'

/** The user's open Liner pages: what each plays, and controls for the others. */
export function DevicesPanel({ onClose }: { onClose: () => void }) {
  const t = useT()
  useWatchDevices()
  const { self, connected, devices } = useDevices()
  const panel = useRef<HTMLElement>(null)
  // this one first, the others stay where they are while they start and stop
  const list = devices && [...devices].sort((a, b) => +(b.id === self) - +(a.id === self) || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))

  useEffect(() => {
    if (panel.current?.closest('dialog')) return // which has its own
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <motion.aside
      ref={panel}
      className="queue"
      initial={{ opacity: 0, y: 24, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 24, scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
    >
      <div className="q-head">
        <strong>{t('player.devices.title')}</strong>
        <span className="spacer" />
        <button className="icon-btn sm" onClick={onClose} aria-label={t('common.actions.close')}>
          <X size={16} />
        </button>
      </div>
      <div className="q-list">
        {list?.map((d) => (
          <DeviceRow key={d.id} device={d} self={self} />
        ))}
        {!connected ? <p className="dev-note">{t('player.devices.offline')}</p> : list && list.length < 2 && <p className="dev-note">{t('player.devices.hint')}</p>}
      </div>
    </motion.aside>
  )
}

function DeviceRow({ device: d, self }: { device: PlayingDevice; self: string }) {
  const t = useT()
  const mine = d.id === self
  const loaded = usePlayer((s) => !!s.queue[s.index])
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState<string>()
  /** where the slider was put, until the device says it is there */
  const [volume, setVolume] = useState<number>()
  const later = useRef<ReturnType<typeof setTimeout>>(undefined)
  const Icon = d.mobile ? Smartphone : Monitor

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true)
    try {
      await f()
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const command = (c: DeviceCommand) => void run(() => api.commandDevice(d.id, c))
  const slide = (v: number) => {
    setVolume(v)
    clearTimeout(later.current)
    later.current = setTimeout(() => {
      api.commandDevice(d.id, 'volume', { volume: v }).catch((e) => toast((e as Error).message, 'error')).finally(() => setVolume((x) => (x === v ? undefined : x)))
    }, 120)
  }
  const rename = (e: FormEvent) => {
    e.preventDefault()
    void run(() => api.commandDevice(d.id, 'rename', { name: name! })).then(() => setName(undefined))
  }

  return (
    <div className={'dev' + (mine ? ' self' : '')} data-device={d.id}>
      {name === undefined ? (
        <div className="dev-head">
          <Icon size={20} aria-hidden />
          <div className="q-meta">
            <div className="q-title">
              {d.name || t('settings.account.unknownDevice')} {mine && <span className="chip accent">{t('player.devices.thisDevice')}</span>}
            </div>
            <div className="q-artist">{d.song ? `${d.song.title} · ${d.song.artist}` : t('player.devices.idle')}</div>
          </div>
          {d.playing && <Bars playing />}
          <button className="icon-btn sm" onClick={() => setName(d.name)} aria-label={`${t('player.devices.rename')} (${d.name})`}>
            <Pencil size={14} />
          </button>
        </div>
      ) : (
        <form className="dev-head" noValidate onSubmit={rename}>
          <input
            className="input"
            autoFocus
            maxLength={40}
            value={name}
            aria-label={t('player.devices.name')}
            onFocus={(e) => e.target.select()}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              e.preventDefault() // the panel stays open
              setName(undefined)
            }}
          />
          <button className="icon-btn sm" disabled={busy} aria-label={t('common.actions.save')}>
            <Check size={16} />
          </button>
        </form>
      )}
      {!mine && d.song && (
        <div className="dev-acts">
          <button className="icon-btn sm" disabled={busy} onClick={() => command('previous')} aria-label={t('player.bar.prev')}>
            <SkipBack size={16} fill="currentColor" />
          </button>
          <button className="icon-btn sm" disabled={busy} onClick={() => command(d.playing ? 'pause' : 'play')} aria-label={t(d.playing ? 'common.actions.pause' : 'common.actions.play')}>
            {d.playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
          </button>
          <button className="icon-btn sm" disabled={busy} onClick={() => command('next')} aria-label={t('player.bar.next')}>
            <SkipForward size={16} fill="currentColor" />
          </button>
          <Range min={0} max={1} step={0.01} value={volume ?? d.volume} onChange={slide} aria-label={t('player.bar.volume')} />
        </div>
      )}
      {!mine && (d.song || loaded) && (
        <div className="dev-moves">
          {d.song && (
            <button className="btn sm" disabled={busy} onClick={() => void run(() => api.transferPlayback(d.id, self))}>
              <ArrowDownToLine size={14} /> {t('player.devices.toHere')}
            </button>
          )}
          {loaded && (
            <button className="btn sm" disabled={busy} onClick={() => void run(() => api.transferPlayback(self, d.id))}>
              <ArrowUpFromLine size={14} /> {t('player.devices.toThere')}
            </button>
          )}
        </div>
      )}
    </div>
  )
}
