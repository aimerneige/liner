import { afterEach, beforeEach, expect, it, vi } from 'vitest'

/** an <audio> whose state the test sets */
class FakeAudio extends EventTarget {
  static all: FakeAudio[] = []
  attr: string | null = null
  currentTime = 0
  duration = NaN
  playbackRate = 1
  volume = 1
  muted = false
  paused = true
  seeking = false
  ended = false
  readyState = 0
  error: { code: number } | null = null
  refuse = false
  constructor() {
    super()
    FakeAudio.all.push(this)
  }
  canPlayType() {
    return ''
  }
  get src() {
    return this.attr ?? ''
  }
  set src(url: string) {
    this.attr = url
    this.currentTime = 0
    this.duration = NaN
    this.readyState = 0
    this.paused = true
  }
  getAttribute() {
    return this.attr
  }
  removeAttribute() {
    this.attr = null
  }
  load() {}
  async play() {
    if (this.refuse) throw new DOMException('no', 'NotAllowedError')
    this.paused = false
    this.fire('play')
  }
  pause() {
    this.paused = true
  }
  fire(type: string) {
    this.dispatchEvent(new Event(type))
  }
  loaded(duration = 100) {
    this.duration = duration
    this.readyState = 4
    this.fire('canplay')
  }
}

beforeEach(() => {
  FakeAudio.all = []
  vi.useFakeTimers()
  vi.stubGlobal('Audio', FakeAudio)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const deck = async (elements: 1 | 2 = 2) => {
  const { AudioDeck } = await import('./deck')
  const d = new AudioDeck(elements)
  const seen: string[] = []
  for (const e of ['loadstart', 'loadedmetadata', 'ended', 'error', 'pause']) d.addEventListener(e, () => seen.push(e))
  return { d, seen, a: FakeAudio.all[0], b: FakeAudio.all[1] }
}

it('goes on with the element that waits, a moment before the song ends', async () => {
  const { d, seen, a, b } = await deck()
  d.addEventListener('ended', () => {
    d.open('/2')
    void d.play()
  })
  d.open('/1')
  await d.play()
  a.loaded()
  d.prepare('/2')
  b.loaded(50)
  expect(d.duration).toBe(100)
  a.currentTime = 99
  a.fire('timeupdate')
  vi.advanceTimersByTime(900)
  expect(seen).toEqual([])
  a.currentTime = 99.98
  vi.advanceTimersByTime(100)
  await Promise.resolve()
  expect(seen).toEqual(['ended', 'loadstart', 'loadedmetadata'])
  expect([d.src, d.duration, d.paused, a.paused]).toEqual(['/2', 50, false, false]) // the first plays its last bit
  a.fire('ended') // which nobody hears of
  vi.advanceTimersByTime(1000)
  expect(seen).toHaveLength(3)
  expect([a.paused, a.attr]).toEqual([true, null])
})

it('stops the song before when another is picked', async () => {
  const { d, seen, a, b } = await deck()
  d.open('/1')
  await d.play()
  a.loaded()
  d.prepare('/2')
  b.loaded()
  d.open('/2')
  expect([d.src, a.attr, seen]).toEqual(['/2', null, ['loadstart']])
  d.prepare('/3')
  d.open('/4') // not the one that waits
  expect([d.src, a.attr]).toEqual(['/4', null])
})

it('leaves a song that cannot be loaded ahead to its turn', async () => {
  const { d, seen, b } = await deck()
  d.open('/1')
  d.prepare('/2')
  b.error = { code: 4 }
  b.fire('error')
  d.prepare('/2')
  expect([b.attr, seen]).toEqual([null, []])
  d.open('/2')
  expect(FakeAudio.all[0].attr).toBe('/2')
})

it('waits for the real end of a transcode, whose length is a guess', async () => {
  const { d, seen, a, b } = await deck()
  d.open('/1?format=flac')
  await d.play()
  a.loaded()
  d.prepare('/2')
  b.loaded()
  a.currentTime = 99.99
  a.fire('timeupdate')
  vi.advanceTimersByTime(2000)
  expect(seen).toEqual([])
  a.fire('ended')
  expect(seen).toEqual(['ended'])
})

it('goes back to the first element when the browser refuses the other', async () => {
  const { d, a, b } = await deck()
  b.refuse = true
  d.addEventListener('ended', () => {
    d.open('/2')
    void d.play()
  })
  d.open('/1')
  await d.play()
  a.loaded()
  d.prepare('/2')
  b.loaded()
  a.currentTime = 99.99
  a.fire('timeupdate')
  await vi.advanceTimersByTimeAsync(100)
  expect([a.attr, a.paused, b.attr]).toEqual(['/2', false, null])
})

it('has one element on iOS', async () => {
  const { d, a, b } = await deck(1)
  d.open('/1')
  d.prepare('/2')
  d.open('/2')
  expect([a.attr, b]).toEqual(['/2', undefined])
})

it('evens out the loudness also without WebAudio, as far as an element can', async () => {
  const { d, a, b } = await deck()
  d.volume = 0.5
  d.open('/1', 0.5)
  d.prepare('/2', 3)
  expect([a.volume, b.volume, d.volume]).toEqual([0.25, 0.5, 0.5])
})
