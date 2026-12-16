// Eight octaves from 62.5 Hz to 16 kHz, with 12 samples per octave.
// Each history row is a time slice. Keep the newest row first for the ridges.
export const BANDS = 96
export const FRAMES = 180
const HZ = 30

export class SpectrumHistory {
  readonly levels = new Float32Array(BANDS)
  readonly peaks = new Float32Array(BANDS)
  readonly rows = new Uint8Array(BANDS * FRAMES)
  private readonly hold = new Float32Array(BANDS)
  private readonly boundaries = new Float32Array(BANDS + 1)
  private binHz = 0
  private last = -1
  count = 0

  sample(freq: Uint8Array, sampleRate: number, time: number, dt: number) {
    const binHz = sampleRate / (2 * freq.length)
    if (binHz !== this.binHz) {
      this.binHz = binHz
      for (let i = 0; i <= BANDS; i++) this.boundaries[i] = 62.5 * 2 ** (i / 12) / binHz
    }

    const frame = Math.floor(time * HZ)
    const reset = this.last < 0 || frame < this.last || frame - this.last > HZ
    const attack = reset ? 1 : 1 - Math.exp(-dt * 29)
    const release = reset ? 1 : 1 - Math.exp(-dt * 7)
    for (let i = 0; i < BANDS; i++) {
      const a = this.boundaries[i], b = this.boundaries[i + 1]
      // At low frequencies an FFT bin can span several semitones.
      // Interpolate narrow bands and preserve transient peaks in wider ones.
      let raw = 0
      if (b - a < 1) {
        const x = (a + b) / 2
        const k = Math.floor(x)
        raw = (freq[k] ?? 0) * (1 - (x - k)) + (freq[k + 1] ?? 0) * (x - k)
      } else {
        for (let k = Math.ceil(a); k < b && k < freq.length; k++) raw = Math.max(raw, freq[k])
      }
      const target = Math.min(1, raw / 255 * (.96 + .32 * i / BANDS))
      const delta = target - this.levels[i]
      this.levels[i] += delta * (delta > 0 ? attack : release)
      if (reset || this.levels[i] >= this.peaks[i]) {
        this.peaks[i] = this.levels[i]
        this.hold[i] = .24
      } else if ((this.hold[i] -= dt) <= 0) {
        this.peaks[i] = Math.max(this.levels[i], this.peaks[i] - dt * .65)
      }
    }

    if (frame === this.last) return
    if (reset) this.count = 0
    const steps = reset ? 1 : frame - this.last
    this.last = frame
    this.rows.copyWithin(steps * BANDS, 0, Math.min(this.count, FRAMES - steps) * BANDS)
    this.count = Math.min(FRAMES, this.count + steps)
    for (let i = 0; i < BANDS; i++) this.rows[i] = Math.round(this.levels[i] * 255)
    for (let j = 1; j < steps; j++) this.rows.copyWithin(j * BANDS, 0, BANDS)
  }
}
