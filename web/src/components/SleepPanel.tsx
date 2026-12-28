import { motion } from 'motion/react'
import { Check, MoonStar, X } from 'lucide-react'
import { useEffect, useReducer, useRef } from 'react'
import { engine } from '../audio/engine'
import { plainPlayback } from '../audio/ios'
import { useT } from '../i18n'
import { fmtTime } from '../lib/format'
import { setSleep, sleepIn, useSleep, type Sleep } from '../lib/sleep'
import { usePlayer } from '../store/player'

const MINUTES = [15, 30, 45, 60, 90]

/** seconds until the music stops */
function left(sleep: Sleep): number {
  if (sleep.kind === 'time') return Math.max(0, Math.ceil((sleep.at - Date.now()) / 1000))
  const { queue, index, duration } = usePlayer.getState()
  const song = Math.max(0, duration - engine.audio.currentTime)
  return sleep.kind === 'song' ? song : queue.slice(index + 1).reduce((n, s) => n + s.duration, song)
}

/** The time left, again every second; undefined without a timer. */
function useTimeLeft() {
  const sleep = useSleep((s) => s.sleep)
  const [, tick] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    if (!sleep) return
    const timer = setInterval(tick, 1000)
    return () => clearInterval(timer)
  }, [sleep])
  return sleep ? fmtTime(left(sleep)) : undefined
}

/** The player bar's button, with the time left beside it once set. */
export function SleepButton({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const t = useT()
  const time = useTimeLeft()
  return (
    <button
      className={'icon-btn sleep-btn' + (open || time ? ' on' : '') + (time ? ' set' : '')}
      onClick={onToggle}
      aria-label={t('player.sleep.title')}
      aria-expanded={open}
      title={time ? `${t('player.sleep.title')} · ${t('player.sleep.left', { time })}` : t('player.sleep.title')}
    >
      <MoonStar size={17} />
      {time && <span>{time}</span>}
    </button>
  )
}

export function SleepPanel({ onClose }: { onClose: () => void }) {
  const t = useT()
  const ref = useRef<HTMLElement>(null)
  const sleep = useSleep((s) => s.sleep)
  const time = useTimeLeft()

  useEffect(() => {
    if (ref.current?.closest('dialog')) return // which has its own
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const option = (key: string, label: string, on: boolean, choose: () => void) => (
    <button
      key={key}
      className="sleep-opt"
      aria-pressed={on}
      onClick={() => {
        choose()
        onClose()
      }}
    >
      {label}
      {on && <Check size={16} />}
    </button>
  )

  return (
    <motion.aside
      ref={ref}
      className="queue sleep-panel"
      initial={{ opacity: 0, y: 24, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 24, scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
    >
      <div className="q-head">
        <strong>{t('player.sleep.title')}</strong>
        {time && <span className="faint sleep-left">{t('player.sleep.left', { time })}</span>}
        <span className="spacer" />
        <button className="icon-btn sm" onClick={onClose} aria-label={t('common.actions.close')}>
          <X size={16} />
        </button>
      </div>
      <div className="q-list">
        {option('song', t('player.sleep.song'), sleep?.kind === 'song', () => setSleep({ kind: 'song' }))}
        {option('album', t('player.sleep.album'), sleep?.kind === 'album', () => setSleep({ kind: 'album' }))}
        {MINUTES.map((m) => option(`${m}`, t('player.sleep.minutes', { count: m }), sleep?.kind === 'time' && sleep.minutes === m, () => sleepIn(m)))}
        {!plainPlayback && <p className="dev-note">{t('player.sleep.hint')}</p>}
        {sleep && (
          <button
            className="btn sm sleep-cancel"
            onClick={() => {
              setSleep(null)
              onClose()
            }}
          >
            {t('player.sleep.cancel')}
          </button>
        )}
      </div>
    </motion.aside>
  )
}
