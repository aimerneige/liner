/**
 * Beat-locked phase clock (a small phase-locked loop driven by onsets).
 *
 * `phase` counts beats continuously: whole numbers fall on the beat, so a
 * shader can draw a motion that repeats once per beat (or every two beats)
 * and stays on the song's tempo between detected onsets. `lock` says how
 * well recent onsets agree with the clock: 0 free-running, 1 locked.
 *
 * Each onset is a unit vector at its phase error around the beat circle.
 * Their decaying sum points at where the beat really is, and its length is
 * the confidence: off-beat hits (eighths, syncopation) partly cancel instead
 * of dragging the clock to the wrong half of the beat.
 */
export class Groove {
  phase = 0
  lock = 0
  /** beats per second the clock is running at */
  hz = 2
  /** phase correction still to be spread over the next frames */
  private pull = 0
  private vx = 0
  private vy = 0
  private weight = 0
  private target = 0

  advance(dt: number, bpm: number, playing: boolean) {
    if (!playing || dt <= 0) return
    if (bpm > 0) this.hz += (bpm / 60 - this.hz) * (1 - Math.exp(-dt * 1.5))
    const step = dt * this.hz
    // Ease a correction in over ~0.1 s so the crowd never jerks, and never
    // let it run the clock backwards.
    const c = Math.max(-step * 0.6, this.pull * (1 - Math.exp(-dt * 12)))
    this.pull -= c
    this.phase += step + c
    // Without onsets the confidence fades within a few seconds.
    this.target *= Math.exp(-dt / 2.5)
    this.lock += (this.target - this.lock) * (1 - Math.exp(-dt * 2.5))
  }

  /** An onset was detected now. */
  onset() {
    const at = this.phase + this.pull
    const err = at - Math.round(at) // -0.5..0.5 beats
    const keep = 0.8
    this.vx = this.vx * keep + Math.cos(err * Math.PI * 2)
    this.vy = this.vy * keep + Math.sin(err * Math.PI * 2)
    this.weight = this.weight * keep + 1
    const mean = Math.atan2(this.vy, this.vx) / (Math.PI * 2)
    const sharp = Math.hypot(this.vx, this.vy) / this.weight
    // Fewer than a handful of onsets say little about where the beat is.
    const trust = Math.min(1, this.weight / 3)
    const corr = mean * (0.2 + 0.25 * (1 - this.lock))
    this.pull -= corr
    // Past onsets now sit `corr` beats closer to the new grid.
    const r = -corr * Math.PI * 2
    const cos = Math.cos(r), sin = Math.sin(r)
    ;[this.vx, this.vy] = [this.vx * cos - this.vy * sin, this.vx * sin + this.vy * cos]
    this.target = trust * Math.min(1, Math.max(0, (sharp - 0.15) / 0.45))
  }

  reset() {
    this.phase = 0
    this.lock = 0
    this.hz = 2
    this.pull = 0
    this.vx = this.vy = this.weight = this.target = 0
  }
}
