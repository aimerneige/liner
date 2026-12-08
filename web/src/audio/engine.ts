/**
 * Audio engine: owns the <audio> element, WebAudio analyser, a high-precision
 * interpolated clock, frequency-band analysis and onset (beat) detection.
 * A single requestAnimationFrame ticker drives every visual subscriber, so the
 * whole app does exactly one rAF per frame regardless of the active style.
 */

export interface FrameInfo {
  /** lyric-time in seconds (media time + offsets) */
  t: number
  dt: number
  now: number
}

type Sub = (f: FrameInfo) => void

class Engine {
  readonly audio: HTMLAudioElement
  ctx?: AudioContext
  analyser?: AnalyserNode
  src?: MediaElementAudioSourceNode
  private gain?: GainNode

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
    this.audio = new Audio()
    this.audio.preload = 'auto'
    this.audio.crossOrigin = 'anonymous'
    const reanchor = () => {
      this.anchorMedia = this.audio.currentTime
      this.anchorPerf = performance.now()
      this.lastRaw = this.audio.currentTime
    }
    this.audio.addEventListener('seeked', reanchor)
    this.audio.addEventListener('play', reanchor)
    this.audio.addEventListener('pause', reanchor)
    this.audio.addEventListener('ratechange', reanchor)
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) reanchor()
    })
  }

  ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume()
      return
    }
    try {
      const ctx = new AudioContext({ latencyHint: 'interactive' })
      const src = ctx.createMediaElementSource(this.audio)
      const analyser = ctx.createAnalyser()
      analyser.fftSize = 2048
      analyser.smoothingTimeConstant = 0.72
      const gain = ctx.createGain()
      // dry path + "karaoke" path (center-channel cancellation, bass preserved)
      const bus = ctx.createGain()
      const dry = ctx.createGain()
      const wet = ctx.createGain()
      wet.gain.value = 0
      src.connect(dry).connect(bus)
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
      bus.connect(analyser)
      analyser.connect(gain)
      gain.connect(ctx.destination)
      this.ctx = ctx
      this.src = src
      this.analyser = analyser
      this.gain = gain
      gain.gain.value = this.volume
      this.audio.volume = 1
      this.freq = new Uint8Array(analyser.frequencyBinCount)
      this.wave = new Uint8Array(analyser.fftSize)
    } catch (e) {
      console.warn('[engine] WebAudio unavailable, using simulated spectrum', e)
      this.fake = true
    }
  }

  get latency() {
    if (!this.ctx || !this.compensateLatency) return 0
    return (this.ctx.outputLatency || 0) + (this.ctx.baseLatency || 0)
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
    } else {
      this.beat *= Math.exp(-dt * 7)
    }
  }

  volume = 1
  private dry?: GainNode
  private wet?: GainNode
  karaoke = false
  setKaraoke(on: boolean) {
    this.ensureContext()
    this.karaoke = on
    if (!this.ctx || !this.dry || !this.wet) return
    const t = this.ctx.currentTime
    this.dry.gain.setTargetAtTime(on ? 0 : 1, t, 0.08)
    this.wet.gain.setTargetAtTime(on ? 1 : 0, t, 0.08)
  }
  setVolume(v: number) {
    this.volume = v
    if (this.gain) this.gain.gain.value = v
    this.audio.volume = this.gain ? 1 : v
  }
}

export const engine = new Engine()
// handy for debugging in devtools
;(window as unknown as { __engine: Engine }).__engine = engine
