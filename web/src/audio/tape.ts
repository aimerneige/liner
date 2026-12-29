/**
 * The cassette deck's sound: music as a worn tape or a very low bit rate leaves
 * it. The highs are gone, loud notes are squashed and rounded to coarse steps,
 * the pitch wavers a little and the tape hisses. Made of WebAudio's own nodes,
 * so it can be switched at any moment and the file played stays the original.
 */

const DRIVE = 1.6
const STEPS = 48

/** saturation, then rounding to a few levels; silence stays silent */
export function tapeCurve(points = 8193) {
  const curve = new Float32Array(points)
  const middle = (points - 1) / 2
  for (let i = 0; i < points; i++) {
    const x = (i - middle) / middle
    curve[i] = Math.round((Math.tanh(DRIVE * x) / Math.tanh(DRIVE)) * STEPS) / STEPS
  }
  return curve
}

export interface TapeSound {
  input: AudioNode
  output: AudioNode
  /** the hiss, which is only there while the tape runs */
  hiss: AudioParam
}

export const HISS = 0.006

export function tapeSound(ctx: BaseAudioContext): TapeSound {
  const filter = (type: BiquadFilterType, frequency: number, Q = 0.7) => {
    const node = ctx.createBiquadFilter()
    node.type = type
    node.frequency.value = frequency
    node.Q.value = Q
    return node
  }
  const level = (value: number) => {
    const node = ctx.createGain()
    node.gain.value = value
    return node
  }
  const input = filter('highpass', 70)

  // Wow and flutter: a short delay that keeps changing bends the pitch, by
  // about 0.25 % slowly and 0.1 % quickly.
  const speed = ctx.createDelay(0.05)
  speed.delayTime.value = 0.006
  for (const [frequency, depth] of [[0.6, 0.00065], [6.3, 0.000025]]) {
    const wobble = ctx.createOscillator()
    wobble.frequency.value = frequency
    wobble.connect(level(depth)).connect(speed.delayTime)
    wobble.start()
  }

  const shaper = ctx.createWaveShaper()
  shaper.curve = tapeCurve()
  // makes up for the drive, so that switching does not change the loudness
  const output = level(0.65)
  input.connect(speed).connect(shaper).connect(filter('lowpass', 5000, 0.54)).connect(filter('lowpass', 5000, 1.3)).connect(output)

  const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate)
  const data = noise.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  const source = ctx.createBufferSource()
  source.buffer = noise
  source.loop = true
  const hiss = level(0)
  source.connect(filter('bandpass', 4200, 0.5)).connect(hiss).connect(output)
  source.start()

  return { input, output, hiss: hiss.gain }
}
