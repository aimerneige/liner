import { t } from '../i18n'

export function fmtTime(sec: number) {
  if (!isFinite(sec) || sec < 0) sec = 0
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = Math.floor(sec % 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`
}

export function fmtLong(sec: number) {
  const m = Math.round(sec / 60)
  if (m < 60) return t('common.format.minutes', { m })
  return t('common.format.hoursMinutes', { h: Math.floor(m / 60), m: m % 60 })
}

/** Deterministic pleasant colour from a string (for spines without artwork). */
export function hashColor(s: string): string {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  const hue = (h >>> 0) % 360
  return `hsl(${hue} 38% 34%)`
}

export function shuffled<T>(a: T[]): T[] {
  const r = [...a]
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[r[i], r[j]] = [r[j], r[i]]
  }
  return r
}

export function qualityLabel(s: { suffix?: string; bitRate?: number; sampleRate?: number; bitDepth?: number }) {
  const parts = [s.suffix?.toUpperCase()]
  if (s.bitDepth && s.sampleRate) parts.push(`${s.bitDepth}bit/${(s.sampleRate / 1000).toFixed(1).replace(/\.0$/, '')}kHz`)
  else if (s.bitRate) parts.push(`${s.bitRate}kbps`)
  return parts.filter(Boolean).join(' · ')
}
