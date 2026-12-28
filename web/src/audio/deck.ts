import { isTranscoded } from './source'

/**
 * Two <audio> elements that look like one. While a song plays from one, the
 * next is loaded into the other; it is started just before the first one ends,
 * so that songs of an album follow each other without a gap. To everything
 * else this is a single element: its events are those of the element that is
 * heard, and "ended" comes that moment early.
 *
 * On iOS there is only one: a second would have to be allowed to play in the
 * background, which it is not known to be.
 */

const EVENTS = [
  'loadstart', 'emptied', 'durationchange', 'loadedmetadata', 'canplay', 'play', 'playing', 'pause',
  'waiting', 'seeking', 'seeked', 'ratechange', 'timeupdate', 'ended', 'error',
] as const

/** ms an element takes from play() until it sounds: a first guess, then measured */
const FIRST_LEAD = 25
const MAX_LEAD = 200
/** ms after which the song before is stopped, should it still go on */
const DRAIN = 400

interface Side {
  el: HTMLAudioElement
  /** loudness of the song in it, see replaygain.ts */
  gain: number
  node?: GainNode
}

export class AudioDeck extends EventTarget {
  private sides: Side[]
  private at = 0
  private master = 1
  private ctx?: AudioContext

  /** what waits in the other element */
  private nextUrl: string | null = null
  /** could not be loaded ahead: left to the usual way */
  private failed: string | null = null
  private timer: ReturnType<typeof setTimeout> | undefined
  /** "ended" was told, the element has yet to get there */
  private leaving = false
  private endsAt = 0
  private lead = FIRST_LEAD
  private draining: Side | null = null
  private drainTimer: ReturnType<typeof setTimeout> | undefined
  private unlocked = false

  constructor(elements: 1 | 2) {
    super()
    this.sides = Array.from({ length: elements }, () => {
      const el = new Audio()
      el.preload = 'auto'
      el.crossOrigin = 'anonymous'
      return { el, gain: 1 }
    })
    for (const side of this.sides)
      for (const type of EVENTS)
        side.el.addEventListener(type, () => (side === this.side ? this.heard(type) : side === this.other && this.waits(type)))
  }

  private get side() {
    return this.sides[this.at]
  }
  private get other(): Side | undefined {
    return this.sides[1 - this.at]
  }
  private get el() {
    return this.side.el
  }

  private emit(type: string) {
    this.dispatchEvent(new Event(type))
  }

  /** an event of the element that is heard */
  private heard(type: (typeof EVENTS)[number]) {
    if (type === 'ended' && this.leaving) return // told already
    if (type === 'seeking' || type === 'play') this.leaving = false
    this.emit(type)
    this.plan()
  }

  /** an event of the one that waits */
  private waits(type: (typeof EVENTS)[number]) {
    if (type === 'canplay') this.plan()
    if (type !== 'error' || !this.nextUrl || !this.other!.el.getAttribute('src')) return
    // left to be tried again, and explained, when it is that song's turn
    this.failed = this.nextUrl
    this.prepare(null)
  }

  /* ---- one song after the other ---------------------------------------- */

  /** Loads the song that will come next; null when none will. Cheap to repeat. */
  prepare(url: string | null, gain = 1) {
    const other = this.other
    if (!other || this.draining || url === this.nextUrl) return
    if (url && url === this.failed) return
    clearTimeout(this.timer)
    this.nextUrl = url
    if (!url) return this.empty(other)
    this.setGainOf(other, gain)
    other.el.src = url
  }

  /** Loads a song to be heard, from the other element if it waits there. */
  open(url: string, gain = 1) {
    clearTimeout(this.timer)
    const { leaving } = this
    this.leaving = false
    this.failed = null
    const old = this.side
    const next = this.other
    if (next && this.nextUrl === url && !next.el.error) {
      this.nextUrl = null
      this.at = 1 - this.at
      this.setGainOf(next, gain)
      if (leaving) {
        this.draining = old
        clearTimeout(this.drainTimer)
        this.drainTimer = setTimeout(() => this.drained(), DRAIN)
        setTimeout(() => this.measure(next, url), 300)
      } else this.empty(old)
      this.emit('emptied')
      this.emit('loadstart')
      // those that listen for it do so after loading, as with one element
      if (next.el.readyState >= 1)
        queueMicrotask(() => {
          if (this.side !== next || next.el.getAttribute('src') !== url) return
          this.emit('durationchange')
          this.emit('loadedmetadata')
        })
      return
    }
    this.prepare(null)
    this.setGainOf(old, gain)
    old.el.src = url
  }

  /** Nothing is loaded any more. */
  clear() {
    clearTimeout(this.timer)
    this.leaving = false
    this.drained()
    this.prepare(null)
    this.empty(this.side)
  }

  private empty(side: Side) {
    if (!side.el.getAttribute('src')) return
    side.el.pause()
    side.el.removeAttribute('src')
    side.el.load()
  }

  private drained() {
    clearTimeout(this.drainTimer)
    const side = this.draining
    this.draining = null
    if (side) this.empty(side)
  }

  /** ms until the song that is heard ends */
  private left() {
    const { el } = this
    return ((el.duration - el.currentTime) / (el.playbackRate || 1)) * 1000
  }

  /** Sets the timer for the end of the song; "ended" itself comes too late to go on without a gap. */
  private plan() {
    clearTimeout(this.timer)
    const { el, other } = this
    if (!other || !this.nextUrl || this.leaving || el.paused || el.seeking || el.ended || other.el.readyState < 3) return
    // the length of a transcode is an estimate
    if (!isFinite(el.duration) || isTranscoded(el.getAttribute('src') ?? '')) return
    const wait = this.left() - this.lead
    if (wait > 1500) return // timeupdate comes by again
    this.timer = setTimeout(() => {
      const left = this.left()
      if (left - this.lead > 5) return this.plan()
      this.leaving = true
      this.endsAt = performance.now() + left
      this.emit('ended')
    }, Math.max(0, wait))
  }

  /** How well the last change went, for the next one. */
  private measure(side: Side, url: string) {
    const { el } = side
    if (this.side !== side || el.paused || el.seeking || el.currentTime <= 0 || el.playbackRate !== 1 || el.getAttribute('src') !== url) return
    const gap = performance.now() - el.currentTime * 1000 - this.endsAt
    if (Math.abs(gap) < 250) this.lead = Math.max(0, Math.min(MAX_LEAD, this.lead + gap * 0.6))
  }

  /* ---- sound ----------------------------------------------------------- */

  /** Plays through WebAudio from now on, each element with its own loudness. */
  connect(ctx: AudioContext, to: AudioNode) {
    this.ctx = ctx
    for (const side of this.sides) {
      const node = ctx.createGain()
      node.gain.value = side.gain
      ctx.createMediaElementSource(side.el).connect(node).connect(to)
      side.node = node
    }
    this.applyVolume()
  }

  /** the loudness of the song that is heard */
  setGain(gain: number) {
    this.setGainOf(this.side, gain, true)
  }

  private setGainOf(side: Side, gain: number, smooth = false) {
    side.gain = gain
    if (side.node && this.ctx) {
      const { currentTime } = this.ctx
      side.node.gain.cancelScheduledValues(currentTime)
      if (smooth) side.node.gain.setTargetAtTime(gain, currentTime, 0.08)
      else side.node.gain.setValueAtTime(gain, currentTime)
    } else this.applyVolume()
  }

  private applyVolume() {
    for (const s of this.sides) s.el.volume = s.node ? this.master : this.master * Math.min(1, s.gain)
  }

  /* ---- what an <audio> has --------------------------------------------- */

  async play() {
    if (!this.unlocked && navigator.userActivation?.isActive !== false) {
      this.unlocked = true
      // Safari lets an element play by itself once it was loaded in a click
      if (this.other && !this.other.el.getAttribute('src')) this.other.el.load()
    }
    const side = this.side
    try {
      await side.el.play()
    } catch (e) {
      const src = side.el.getAttribute('src')
      if ((e as Error).name !== 'NotAllowedError' || !this.draining || this.side !== side || !src) throw e
      // not this element, then: go on with the one that has played
      this.drained()
      this.sides = [this.other!]
      this.at = 0
      this.setGainOf(this.side, side.gain)
      side.el.removeAttribute('src')
      this.el.src = src
      await this.el.play()
    }
  }
  pause() {
    clearTimeout(this.timer)
    this.drained()
    this.el.pause()
  }

  get src() {
    return this.el.src
  }
  set src(url: string) {
    this.el.src = url
  }
  get currentSrc() {
    return this.el.currentSrc
  }
  getAttribute(name: string) {
    return this.el.getAttribute(name)
  }
  get currentTime() {
    return this.el.currentTime
  }
  set currentTime(t: number) {
    this.el.currentTime = t
  }
  get playbackRate() {
    return this.el.playbackRate
  }
  set playbackRate(r: number) {
    this.el.playbackRate = r
  }
  get volume() {
    return this.master
  }
  set volume(v: number) {
    this.master = v
    this.applyVolume()
  }
  get muted() {
    return this.el.muted
  }
  set muted(m: boolean) {
    for (const s of this.sides) s.el.muted = m
  }
  get duration() {
    return this.el.duration
  }
  get paused() {
    return this.el.paused
  }
  get ended() {
    return this.el.ended
  }
  get seeking() {
    return this.el.seeking
  }
  get error() {
    return this.el.error
  }
  get readyState() {
    return this.el.readyState
  }
  get buffered() {
    return this.el.buffered
  }
  get seekable() {
    return this.el.seekable
  }
}
