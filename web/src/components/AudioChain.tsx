import { motion } from 'motion/react'
import { Cable, FileMusic, SlidersHorizontal, Speaker, X } from 'lucide-react'
import { useEffect, useReducer, useRef, type ReactNode } from 'react'
import type { Song } from '../api/client'
import { audioChain, chainBadge, khz, type AudioChain } from '../audio/chain'
import { engine } from '../audio/engine'
import { plainPlayback } from '../audio/ios'
import { songGain } from '../audio/replaygain'
import { useT } from '../i18n'
import { useStore as useLumina } from '../lumina/core/store'
import { usePlayer } from '../store/player'

/** Re-render when the engine loads another URL, starts its context or changes karaoke. */
function useEngineChanges() {
  const [, bump] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    const a = engine.audio
    const events = ['loadstart', 'play', 'emptied'] as const
    for (const e of events) a.addEventListener(e, bump)
    const off = engine.subscribeKaraoke(bump)
    return () => {
      for (const e of events) a.removeEventListener(e, bump)
      off()
    }
  }, [])
}

export function useAudioChain(song: Song | undefined): AudioChain | undefined {
  useEngineChanges()
  const volume = usePlayer((s) => s.volume)
  const levelling = useLumina((s) => s.settings.replayGain)
  if (!song) return undefined
  return audioChain({
    song,
    src: engine.audio.getAttribute('src') ?? '',
    outputRate: engine.ctx?.sampleRate,
    volume,
    gain: plainPlayback ? 1 : songGain(song, levelling),
    karaoke: engine.activeKaraokeMode,
  })
}

/** Player-bar badge with the source format; opens the audio path. */
export function AudioChainBadge({ chain, open, onToggle }: { chain: AudioChain; open: boolean; onToggle: () => void }) {
  const t = useT()
  return (
    <button
      className={'chain-badge ' + chain.verdict + (open ? ' on' : '')}
      onClick={onToggle}
      aria-label={t('player.chain.title')}
      aria-expanded={open}
      title={`${t('player.chain.title')} · ${t(`player.chain.${chain.verdict}`)}`}
    >
      <span className="chain-dot" />
      <span className="chain-full">{chainBadge(chain)}</span>
      <span className="chain-short">{chain.codec}</span>
    </button>
  )
}

export function AudioChainPanel({ chain, onClose }: { chain: AudioChain; onClose: () => void }) {
  const t = useT()
  const ref = useRef<HTMLElement>(null)

  useEffect(() => {
    if (ref.current?.closest('dialog')) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const onDown = (e: PointerEvent) => {
      const el = e.target as Element
      if (!ref.current?.contains(el) && !el.closest?.('.chain-badge')) onClose()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [onClose])

  const c = chain
  const spec = [
    c.codec,
    c.bitDepth && c.sampleRate ? `${c.bitDepth} bit / ${khz(c.sampleRate)} kHz` : c.sampleRate ? `${khz(c.sampleRate)} kHz` : '',
    c.bitRate ? `${c.bitRate} kbps` : '',
  ]
    .filter(Boolean)
    .join(' · ')

  const volume =
    c.volume >= 1
      ? t('player.chain.volumeUnity')
      : c.volume <= 0
        ? t('player.chain.volumeMuted')
        : t('player.chain.volumeAttenuated', { percent: Math.round(c.volume * 100), db: c.gainDb.toFixed(1) })

  // on iOS songs go straight to the system, which does not say at what rate
  const plain = plainPlayback && !c.outputRate
  const output = !c.outputRate
    ? t('player.chain.outputPending')
    : !c.sampleRate
      ? t('player.chain.outputRate', { rate: khz(c.outputRate) })
      : c.resampled
        ? t('player.chain.outputResampled', { from: khz(c.sampleRate), to: khz(c.outputRate) })
        : t('player.chain.outputMatch', { rate: khz(c.outputRate) })

  return (
    <motion.aside
      ref={ref}
      className="chain-panel"
      initial={{ opacity: 0, y: 24, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 24, scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
    >
      <div className="q-head">
        <strong>{t('player.chain.title')}</strong>
        <span className={'chain-verdict ' + c.verdict}>{t(`player.chain.${c.verdict}`)}</span>
        <span className="spacer" />
        <button className="icon-btn sm" onClick={onClose} aria-label={t('common.actions.close')}>
          <X size={16} />
        </button>
      </div>
      <ol className="chain-steps">
        <Step icon={<FileMusic size={15} />} label={t('player.chain.source')} state={c.lossless ? 'ok' : 'note'}>
          <div className="chain-value">{spec}</div>
          <div>{c.lossless ? t('player.chain.sourceLossless') : t('player.chain.sourceLossy')}</div>
        </Step>
        <Step icon={<Cable size={15} />} label={t('player.chain.transport')} state={c.lowered ? 'note' : 'ok'}>
          {c.local && <div>{t('player.chain.transportLocal')}</div>}
          <div>
            {c.lowered
              ? t('player.chain.transportLowered', { rate: c.lowered })
              : c.transcoded
                ? t('player.chain.transportFlac', { codec: c.codec })
                : t('player.chain.transportOriginal')}
          </div>
        </Step>
        <Step
          icon={<SlidersHorizontal size={15} />}
          label={t('player.chain.processing')}
          state={c.karaoke !== 'off' ? 'warn' : c.volume >= 1 && !c.replayGainDb ? 'ok' : 'note'}
        >
          {!plain && <div>{t('player.chain.processingFloat')}</div>}
          <div>{volume}</div>
          {!!c.replayGainDb && <div>{t('player.chain.replayGain', { db: (c.replayGainDb > 0 ? '+' : '') + c.replayGainDb.toFixed(1) })}</div>}
          {c.karaoke === 'algorithm' && <div className="chain-warn">{t('player.chain.karaokeAlgorithm')}</div>}
          {c.karaoke === 'track' && <div className="chain-warn">{t('player.chain.karaokeTrack')}</div>}
        </Step>
        {!plain && (
          <Step icon={<Speaker size={15} />} label={t('player.chain.output')} state={c.resampled ? 'note' : 'ok'}>
            {output}
          </Step>
        )}
      </ol>
      <p className="chain-foot">{t('player.chain.mixer')}</p>
    </motion.aside>
  )
}

function Step({ icon, label, state, children }: { icon: ReactNode; label: string; state: 'ok' | 'note' | 'warn'; children: ReactNode }) {
  return (
    <li className={'chain-step ' + state}>
      <span className="chain-icon">{icon}</span>
      <div className="chain-body">
        <div className="chain-label">{label}</div>
        <div className="chain-text">{children}</div>
      </div>
    </li>
  )
}
