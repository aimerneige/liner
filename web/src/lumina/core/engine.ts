/**
 * Audio engine: owns the <audio> element, WebAudio analyser, a high-precision
 * interpolated clock, frequency-band analysis and onset (beat) detection.
 * A single requestAnimationFrame ticker drives every visual subscriber, so the
 * whole app does exactly one rAF per frame regardless of the active style.
 */

import { fallbackSource, forgetFallback, playableSource } from '../../audio/source'
import { AudioDeck } from '../../audio/deck'
import { plainPlayback } from '../../audio/ios'
import { HISS, tapeSound, type TapeSound } from '../../audio/tape'
import { Groove } from './groove'

export interface FrameInfo {
  /** lyric-time in seconds (media time + offsets) */
  t: number
  dt: number
  now: number
}

type Sub = (f: FrameInfo) => void

export type KaraokeMode = 'algorithm' | 'track'
export type ActiveKaraokeState = 'off' | 'algorithm' | 'track'

class Engine {
  /** the songs: two elements behind it, which take turns */
  readonly audio: AudioDeck
  readonly accAudio: HTMLAudioElement
  ctx?: AudioContext
  analyser?: AnalyserNode
  accSrc?: MediaElementAudioSourceNode
  private gain?: GainNode
  /** down to silence before the sleep timer stops */
  private fader?: GainNode
  /** loudness of the song (audio/replaygain.ts); its accompaniment has the same */
  private songGain = 1

  freq = new Uint8Array(1024)
  wave = new Uint8Array(2048)
  /** smoothed band energies 0..1 */
  bass = 0
  mid = 0
  treble = 0
  energy = 0
  /** decaying beat pulse 0..1 */
  beat = 0
  beatCount = 0
  bpm = 0
  /** beat-locked phase clock, for motion that keeps the song's tempo */
  readonly groove = new Groove()

  /** total offset (s) added to media time: user offset + file offset */
  offset = 0
  compensateLatency = true

  mediaTime = 0
  time = 0
  private anchorMedia = 0
  private anchorPerf = 0
  private lastRaw = -1

  private subs = new Set<Sub>()
  private raf = 0
  private lastNow = 0
  private fluxHist: number[] = []
  private prevBass = 0
  private lastBeatAt = 0
  private beatIntervals: number[] = []
  /** simulated spectrum for when analyser unavailable */
  private fake = false

  constructor() {
    this.audio = new AudioDeck(plainPlayback ? 1 : 2)
    this.accAudio = new Audio()
    this.accAudio.preload = 'auto'
    this.accAudio.crossOrigin = 'anonymous'
    const reanchor = () => {
      this.anchorMedia = this.audio.currentTime
      this.anchorPerf = performance.now()
      this.lastRaw = this.audio.currentTime
    }
    // A new song brings its own tempo.
    this.audio.addEventListener('loadstart', () => {
      this.bpm = 0
      this.beatIntervals = []
      this.groove.reset()
    })
    this.audio.addEventListener('seeked', () => {
      reanchor()
      if (this.wantTrackAccompaniment()) this.syncAccompaniment(true)
    })
    this.audio.addEventListener('play', () => {
      reanchor()
      if (this.wantTrackAccompaniment()) this.syncAccompaniment(true)
    })
    this.audio.addEventListener('pause', () => {
      reanchor()
      if (!this.accAudio.paused) this.accAudio.pause()
    })
    this.audio.addEventListener('ratechange', () => {
      reanchor()
      this.accAudio.playbackRate = this.audio.playbackRate
    })
    this.accAudio.addEventListener('loadedmetadata', () => {
      if (this.wantTrackAccompaniment()) this.syncAccompaniment(true)
    })
    this.accAudio.addEventListener('canplay', () => {
      if (!this.accLoadedUrl) return
      this.accReady = true
      if (this.wantTrackAccompaniment()) {
        this.syncAccompaniment(false)
        this.applyGains()
      }
      this.emitKaraoke()
    })
    this.accAudio.addEventListener('error', () => {
      if (!this.accLoadedUrl) return
      const src = this.accAudio.getAttribute('src') ?? ''
      const alt = fallbackSource(src, this.accAudio.error)
      if (alt) {
        this.accAudio.src = alt
        this.accAudio.load()
        return
      }
      forgetFallback(src)
      console.warn('[engine] Failed to load accompaniment track, falling back to algorithm')
      this.accompanimentError = true
      this.accReady = false
      this.applyKaraokeState()
      this.emitKaraoke()
    })
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) return
      reanchor()
      // iOS suspended it in the background
      if (plainPlayback && this.ctx && !this.audio.paused) this.ensureContext()
    })
  }

  /** `needed`: what is about to play cannot do without WebAudio (see audio/ios.ts) */
  ensureContext(needed = false) {
    if (this.ctx) {
      // iOS also has "interrupted", after a call or in the background
      if (this.ctx.state !== 'running') void this.ctx.resume().catch(() => {})
      return
    }
    if (plainPlayback && !needed) return
    try {
      // newer versions of iOS may then leave it running in the background
      const session = (navigator as { audioSession?: { type: string } }).audioSession
      if (plainPlayback && session) session.type = 'playback'
      const ctx = new AudioContext({ latencyHint: 'interactive' })
      if (this.sink) void this.setSink(this.sink).catch((e) => console.warn('[engine] audio device', e))
      const src = ctx.createGain()
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 2048
      analyser.smoothingTimeConstant = 0.72
      const gain = ctx.createGain()
      // dry path + "karaoke" path (center-channel cancellation, bass preserved)
      const bus = ctx.createGain()
      const dry = ctx.createGain()
      const wet = ctx.createGain()
      const accGain = ctx.createGain()
      wet.gain.value = 0
      accGain.gain.value = 0
      src.connect(dry).connect(bus)
      const accSrc = ctx.createMediaElementSource(this.accAudio)
      accSrc.connect(accGain).connect(bus)
      const split = ctx.createChannelSplitter(2)
      const inv = ctx.createGain()
      inv.gain.value = -1
      const side = ctx.createGain()
      side.channelCount = 1
      side.channelCountMode = 'explicit'
      side.channelInterpretation = 'speakers'
      src.connect(split)
      split.connect(side, 0)
      split.connect(inv, 1)
      inv.connect(side)
      const low = ctx.createBiquadFilter()
      low.type = 'lowpass'
      low.frequency.value = 180
      src.connect(low)
      const lowG = ctx.createGain()
      lowG.gain.value = 0.9
      low.connect(lowG)
      side.connect(wet)
      lowG.connect(wet)
      wet.connect(bus)
      this.dry = dry
      this.wet = wet
      this.accGain = accGain
      // past the tape or, as ever, untouched
      const clean = ctx.createGain()
      bus.connect(clean).connect(analyser)
      this.bus = bus
      this.clean = clean
      analyser.connect(gain)
      const fader = ctx.createGain()
      gain.connect(fader).connect(ctx.destination)
      this.audio.connect(ctx, src)
      this.fader = fader
      this.ctx = ctx
      this.accSrc = accSrc
      this.analyser = analyser
      this.gain = gain
      gain.gain.value = this.volume
      this.audio.volume = 1
      this.accAudio.volume = 1
      this.audio.muted = false
      this.accAudio.muted = false
      this.freq = new Uint8Array(analyser.frequencyBinCount)
      this.wave = new Uint8Array(analyser.fftSize)
      this.applyGains(true)
      this.applyTape()
    } catch (e) {
      console.warn('[engine] WebAudio unavailable, using simulated spectrum', e)
      this.fake = true
    }
  }

  get latency() {
    if (!this.ctx || !this.compensateLatency) return 0
    return (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0)
  }

  /** the lyrics' time right now; `time` stands still while the page is hidden */
  get lyricTime() {
    return this.audio.currentTime + this.offset - (this.audio.paused ? 0 : this.latency)
  }

  /** the audio device to play on; '' is the system's */
  private sink = ''

  async setSink(id: string) {
    this.sink = id
    const ctx = this.ctx as (AudioContext & { setSinkId(id: string): Promise<void> }) | null
    if (!ctx) return
    await ctx.setSinkId(id)
    // it stops when its device goes away, and changing to another does not start it again
    if (ctx.state === 'suspended' && !this.audio.paused) await ctx.resume()
  }

  /** Loads a song; without one, there is nothing to play. `gain`: its loudness. */
  load(url: string | null, gain = 1) {
    this.songGain = gain
    if (url) this.audio.open(url, gain)
    else this.audio.clear()
    this.applyGains()
  }

  /** The loudness of the song that plays has changed. */
  setSongGain(gain: number) {
    this.songGain = gain
    this.audio.setGain(gain)
    this.applyGains()
  }

  /** Falls silent over this time; nothing happens where the volume cannot be set. */
  fadeOut(seconds: number) {
    if (!this.ctx || !this.fader) return
    const { gain } = this.fader
    const now = this.ctx.currentTime
    gain.cancelScheduledValues(now)
    gain.setValueAtTime(1, now)
    gain.linearRampToValueAtTime(0, now + seconds)
  }

  /** `after`: seconds, for what was just paused to be silent first */
  endFade(after = 0) {
    if (!this.ctx || !this.fader) return
    const { gain } = this.fader
    const now = this.ctx.currentTime
    if (after) gain.cancelAndHoldAtTime?.(now)
    else gain.cancelScheduledValues(now)
    gain.setValueAtTime(1, now + after)
  }

  async play() {
    this.ensureContext()
    try {
      await this.audio.play()
    } catch (e) {
      console.warn(e)
    }
  }

  pause() {
    this.audio.pause()
  }

  toggle() {
    if (this.audio.paused) void this.play()
    else this.pause()
  }

  seek(t: number) {
    const d = this.audio.duration
    if (!isFinite(d)) return
    this.audio.currentTime = Math.max(0, Math.min(d - 0.05, t))
    this.anchorMedia = this.audio.currentTime
    this.anchorPerf = performance.now()
    this.mediaTime = this.anchorMedia
  }

  /** seek so that lyric-time equals t */
  seekLyric(t: number) {
    this.seek(t - this.offset + 0.001)
  }

  subscribe(fn: Sub) {
    this.subs.add(fn)
    if (!this.raf) this.start()
    return () => {
      this.subs.delete(fn)
    }
  }

  private start() {
    this.lastNow = performance.now()
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop)
      const dt = Math.min(0.1, (now - this.lastNow) / 1000)
      this.lastNow = now
      this.updateClock(now)
      if (this.wantTrackAccompaniment() && now - this.lastAccSync > 250) {
        this.lastAccSync = now
        this.syncAccompaniment(false)
      }
      this.analyse(dt, now)
      const f: FrameInfo = { t: this.time, dt, now }
      for (const s of this.subs) {
        try {
          s(f)
        } catch (e) {
          console.error(e)
        }
      }
    }
    this.raf = requestAnimationFrame(loop)
  }

  private updateClock(now: number) {
    const a = this.audio
    const raw = a.currentTime
    if (a.paused || a.seeking) {
      this.mediaTime = raw
      this.anchorMedia = raw
      this.anchorPerf = now
    } else {
      if (raw !== this.lastRaw) {
        const predicted = this.anchorMedia + ((now - this.anchorPerf) / 1000) * a.playbackRate
        // re-anchor on real update; smooth tiny corrections to avoid visible jitter
        const err = raw - predicted
        if (Math.abs(err) > 0.12) {
          this.anchorMedia = raw
          this.anchorPerf = now
        } else {
          this.anchorMedia = predicted + err * 0.25
          this.anchorPerf = now
        }
        this.lastRaw = raw
      }
      const t = this.anchorMedia + ((now - this.anchorPerf) / 1000) * a.playbackRate
      this.mediaTime = Math.max(0, t)
    }
    this.time = this.mediaTime + this.offset - (a.paused ? 0 : this.latency)
  }

  private analyse(dt: number, now: number) {
    const playing = !this.audio.paused
    if (this.analyser && !this.fake) {
      this.analyser.getByteFrequencyData(this.freq)
      this.analyser.getByteTimeDomainData(this.wave)
    } else {
      // gentle simulated spectrum so visuals stay alive
      const t = now / 1000
      for (let i = 0; i < this.freq.length; i++) {
        const v = playing ? 120 + 80 * Math.sin(t * 3 + i * 0.08) * Math.exp(-i / 300) : 0
        this.freq[i] = Math.max(0, v)
      }
      for (let i = 0; i < this.wave.length; i++) this.wave[i] = 128 + (playing ? 30 * Math.sin(t * 20 + i * 0.05) : 0)
    }
    const sr = this.ctx?.sampleRate ?? 44100
    const binHz = sr / 2 / this.freq.length
    const band = (lo: number, hi: number) => {
      const a = Math.max(0, Math.floor(lo / binHz))
      const b = Math.min(this.freq.length - 1, Math.ceil(hi / binHz))
      let s = 0
      for (let i = a; i <= b; i++) s += this.freq[i]
      return s / ((b - a + 1) * 255)
    }
    const rawBass = band(25, 160)
    const rawMid = band(400, 2500)
    const rawTreble = band(4000, 14000)
    const k = 1 - Math.exp(-dt * 18)
    this.bass += (rawBass - this.bass) * k
    this.mid += (rawMid - this.mid) * k
    this.treble += (rawTreble - this.treble) * k
    this.energy = this.bass * 0.5 + this.mid * 0.35 + this.treble * 0.15

    // onset detection on low band flux
    const flux = Math.max(0, rawBass - this.prevBass)
    this.prevBass = rawBass
    this.fluxHist.push(flux)
    if (this.fluxHist.length > 43) this.fluxHist.shift()
    const mean = this.fluxHist.reduce((a, b) => a + b, 0) / this.fluxHist.length
    const sd = Math.sqrt(this.fluxHist.reduce((a, b) => a + (b - mean) ** 2, 0) / this.fluxHist.length)
    const since = now - this.lastBeatAt
    if (playing && flux > mean + sd * 1.6 && flux > 0.012 && rawBass > 0.25 && since > 230) {
      this.beat = 1
      this.beatCount++
      if (since < 1500) {
        this.beatIntervals.push(since)
        if (this.beatIntervals.length > 24) this.beatIntervals.shift()
        const sorted = [...this.beatIntervals].sort((a, b) => a - b)
        let med = sorted[Math.floor(sorted.length / 2)]
        while (med < 333) med *= 2
        while (med > 1000) med /= 2
        this.bpm = Math.round(60000 / med)
      }
      this.lastBeatAt = now
      this.groove.onset()
    } else {
      this.beat *= Math.exp(-dt * 7)
    }
    this.groove.advance(dt, this.bpm, playing)
  }

  private bus?: GainNode
  private clean?: GainNode
  private tape?: TapeSound & { gain: GainNode }
  private tapeOn = false
  private tapeTimer: ReturnType<typeof setTimeout> | undefined

  /** The cassette deck's sound (audio/tape.ts). Not on iOS, where songs do not pass through WebAudio. */
  setTape(on: boolean) {
    if (plainPlayback || on === this.tapeOn) return
    this.tapeOn = on
    this.applyTape()
  }

  private applyTape() {
    const { ctx, bus, clean, analyser, tapeOn: on } = this
    if (!ctx || !bus || !clean || !analyser || (!on && !this.tape)) return
    if (!this.tape) {
      const sound = tapeSound(ctx)
      const gain = ctx.createGain()
      gain.gain.value = 0
      sound.output.connect(gain)
      this.tape = { ...sound, gain }
      const run = () => this.applyHiss()
      for (const type of ['play', 'pause', 'ended']) this.audio.addEventListener(type, run)
    }
    const { input, gain } = this.tape
    clearTimeout(this.tapeTimer)
    if (on) {
      bus.connect(input)
      gain.connect(analyser)
    } else {
      // once it has faded out, nothing but the original is left in the way
      this.tapeTimer = setTimeout(() => {
        bus.disconnect(input)
        gain.disconnect()
      }, 400)
    }
    const now = ctx.currentTime
    clean.gain.setTargetAtTime(on ? 0 : 1, now, 0.03)
    gain.gain.setTargetAtTime(on ? 1 : 0, now, 0.03)
    this.applyHiss()
  }

  private applyHiss() {
    if (this.ctx) this.tape?.hiss.setTargetAtTime(this.tapeOn && !this.audio.paused ? HISS : 0, this.ctx.currentTime, 0.05)
  }

  volume = 1
  private dry?: GainNode
  private wet?: GainNode
  private accGain?: GainNode
  karaoke = false
  karaokeMode: KaraokeMode = 'track'
  accompanimentUrl: string | null = null
  accompanimentOffset = 0
  accompanimentError = false
  private accLoadedUrl: string | null = null
  private accReady = false
  private lastAccSync = 0
  private karaokeSubs = new Set<() => void>()

  subscribeKaraoke(fn: () => void) {
    this.karaokeSubs.add(fn)
    return () => {
      this.karaokeSubs.delete(fn)
    }
  }

  private emitKaraoke() {
    for (const fn of this.karaokeSubs) {
      try {
        fn()
      } catch (e) {
        console.error(e)
      }
    }
  }

  private wantTrackAccompaniment() {
    return this.karaoke && this.karaokeMode === 'track' && !!this.accompanimentUrl && !this.accompanimentError
  }

  get activeKaraokeMode(): ActiveKaraokeState {
    if (!this.karaoke) return 'off'
    if (this.wantTrackAccompaniment()) return 'track'
    return 'algorithm'
  }

  get accompanimentLoading() {
    return this.wantTrackAccompaniment() && !this.accReady && this.accAudio.readyState < 2
  }

  setKaraoke(on: boolean) {
    if (on) this.ensureContext(true) // from a click, without which iOS keeps it silent
    this.karaoke = on
    this.applyKaraokeState()
    this.emitKaraoke()
  }

  setKaraokeMode(mode: KaraokeMode) {
    if (this.karaokeMode === mode) return
    this.karaokeMode = mode
    if (this.karaoke) this.ensureContext()
    this.applyKaraokeState()
    this.emitKaraoke()
  }

  setAccompaniment(url: string | null, offsetSec = 0) {
    const urlChanged = url !== this.accompanimentUrl
    this.accompanimentOffset = offsetSec
    if (urlChanged) {
      this.accompanimentUrl = url
      this.accompanimentError = false
      this.accReady = false
      this.accAudio.pause()
      if (!url || !this.wantTrackAccompaniment()) {
        this.accLoadedUrl = null
        this.accAudio.removeAttribute('src')
        this.accAudio.load()
      }
    }
    this.applyKaraokeState()
    if (!urlChanged && this.wantTrackAccompaniment()) {
      this.syncAccompaniment(true)
    }
    this.emitKaraoke()
  }

  setAccompanimentOffset(offsetSec: number) {
    this.accompanimentOffset = offsetSec
    if (this.wantTrackAccompaniment()) this.syncAccompaniment(true)
  }

  private applyKaraokeState() {
    const wantTrack = this.wantTrackAccompaniment()
    if (wantTrack && this.accompanimentUrl) {
      this.ensureContext()
      if (this.accLoadedUrl !== this.accompanimentUrl) {
        this.accLoadedUrl = this.accompanimentUrl
        this.accReady = false
        this.accAudio.src = playableSource(this.accompanimentUrl)
        this.accAudio.load()
      }
      this.syncAccompaniment(true)
    } else {
      if (!this.accAudio.paused) this.accAudio.pause()
    }
    this.applyGains()
  }

  private applyGains(immediate = false) {
    const wantTrack = this.wantTrackAccompaniment()
    const trackReady = wantTrack && (this.accReady || this.accAudio.readyState >= 2)
    let dryVal = 1
    let wetVal = 0
    let accVal = 0
    if (this.karaoke) {
      if (wantTrack) {
        if (trackReady) {
          dryVal = 0
          wetVal = 0
          accVal = this.songGain
        } else {
          // Keep original audible while accompaniment buffers its first chunk
          dryVal = 1
          wetVal = 0
          accVal = 0
        }
      } else {
        dryVal = 0
        wetVal = 1
        accVal = 0
      }
    }
    if (this.ctx && this.dry && this.wet && this.accGain) {
      const t = this.ctx.currentTime
      if (immediate) {
        this.dry.gain.setValueAtTime(dryVal, t)
        this.wet.gain.setValueAtTime(wetVal, t)
        this.accGain.gain.setValueAtTime(accVal, t)
      } else {
        this.dry.gain.setTargetAtTime(dryVal, t, 0.08)
        this.wet.gain.setTargetAtTime(wetVal, t, 0.08)
        this.accGain.gain.setTargetAtTime(accVal, t, 0.08)
      }
    } else if (this.fake || plainPlayback) {
      const muted = this.volume === 0
      this.audio.muted = muted || trackReady
      this.accAudio.muted = muted || !trackReady
    }
  }

  private syncAccompaniment(forceSeek: boolean) {
    if (!this.wantTrackAccompaniment()) return
    const desired = this.audio.currentTime + this.accompanimentOffset
    const dur = this.accAudio.duration
    if (this.audio.paused) {
      if (!this.accAudio.paused) this.accAudio.pause()
      if (this.accAudio.readyState >= 1) {
        const clamped = Math.max(0, isFinite(dur) ? Math.min(dur, desired) : desired)
        if (forceSeek || Math.abs(this.accAudio.currentTime - clamped) > 0.12) {
          this.accAudio.currentTime = clamped
        }
      }
      return
    }
    if (desired < 0) {
      if (!this.accAudio.paused) this.accAudio.pause()
      if (this.accAudio.readyState >= 1 && this.accAudio.currentTime > 0.05) {
        this.accAudio.currentTime = 0
      }
      return
    }
    if (isFinite(dur) && desired >= dur - 0.05) {
      if (!this.accAudio.paused) this.accAudio.pause()
      return
    }
    if (this.accAudio.readyState >= 1) {
      if (forceSeek || Math.abs(this.accAudio.currentTime - desired) > 0.12) {
        this.accAudio.currentTime = desired
      }
    }
    this.accAudio.playbackRate = this.audio.playbackRate
    if (this.accAudio.paused) {
      void this.accAudio.play().catch(() => {})
    }
  }

  setVolume(v: number) {
    this.volume = v
    if (this.gain) this.gain.gain.value = v
    this.audio.volume = this.gain ? 1 : v
    this.accAudio.volume = this.gain ? 1 : v
    if (plainPlayback && !this.ctx) this.applyGains() // iOS ignores the volume
  }
}

export const engine = new Engine()
// handy for debugging in devtools
;(window as unknown as { __engine: Engine }).__engine = engine
