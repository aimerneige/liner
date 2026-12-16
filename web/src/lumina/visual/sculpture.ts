import vertex from './sculpture.vert?raw'
import fragment from './sculpture.frag?raw'
import { hexToRgb } from '../core/color'
import type { Sculpture, visualTheme } from './visualTheme'

export interface Sound {
  time: number
  bass: number
  mid: number
  treble: number
  beat: number
  bands: Float32Array
}

type Theme = ReturnType<typeof visualTheme>
const shapes = {
  silk:   { id: 0, columns: 256, rows: 40, count: 3, aspect: 1.77 },
  orbit:  { id: 1, columns: 128, rows: 64, count: 6, aspect: 1.37 },
  flower: { id: 2, columns: 36, rows: 24, count: 30, aspect: 1.08 },
  sea:    { id: 3, columns: 192, rows: 96, count: 1, aspect: 2.26 },
}

// Share a regular parametric grid across all instances, with primitive restart
// separating the rows. All deformation and surface normals stay on the GPU.
function grid(columns: number, rows: number) {
  const indices = new Uint16Array((2 * (columns + 1) + 1) * rows)
  let i = 0
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x <= columns; x++) {
      const index = y * (columns + 1) + x
      indices[i++] = index
      indices[i++] = index + columns + 1
    }
    indices[i++] = 65535
  }
  return indices
}

export function createSculpture(canvas: HTMLCanvasElement, shape: Sculpture, theme: Theme, eco: boolean) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, powerPreference: 'low-power' })
  if (!gl) return
  const program = gl.createProgram()
  if (!program) return
  for (const [type, src] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('Visualizer', gl.getProgramInfoLog(program))
    gl.deleteProgram(program)
    return
  }
  gl.useProgram(program)
  const loc = (key: string) => gl.getUniformLocation(program, key)
  const time = loc('time'), bass = loc('bass'), mid = loc('mid'), treble = loc('treble'), beat = loc('beat')
  const bands = loc('bands[0]')
  const pass = loc('pass'), scale = loc('scale'), height = loc('height')
  const { id, columns, rows, count, aspect } = shapes[shape]
  const down = eco ? 2 : 1
  const firstLayer = loc('firstLayer'), dimensions = loc('grid'), portrait = loc('portrait')
  // The thin rails share the main surface's path but need few cross sections.
  const rails = shape === 'orbit' || shape === 'silk'
  const body = grid(columns / down, rows / down)
  const trim = rails ? grid(columns / down, 4) : new Uint16Array()
  const indices = new Uint16Array(body.length + trim.length)
  indices.set(body)
  indices.set(trim, body.length)
  const buffer = gl.createBuffer()
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
  gl.uniform1i(loc('shape'), id)
  gl.uniform1f(loc('paper'), Number(theme.paper))
  for (const key of ['base', 'edge'] as const) {
    gl.uniform3fv(loc(key), hexToRgb(theme[key]).map(v => v / 255))
  }
  gl.enable(gl.BLEND)
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  if (shape === 'sea') gl.disable(gl.DEPTH_TEST)
  else gl.enable(gl.DEPTH_TEST)
  return {
    draw(sound: Sound) {
      const w = canvas.width, h = canvas.height
      const tilt = shape === 'silk' ? Math.max(0, Math.min(1, 2.2 - 1.6 * w / h)) : 0
      // Reserve the full sweep of the ribbon, even on a strong downbeat.
      const fit = shape === 'silk'
        ? Math.min(h / (1.26 + .52 * tilt), w / (aspect - .17 * tilt * tilt))
        : Math.min(h, w / aspect)
      gl.uniform1f(portrait, tilt)
      gl.viewport(0, 0, w, h)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.uniform2f(scale, fit / w, fit / h)
      gl.uniform1f(height, h)
      gl.uniform1f(time, sound.time)
      gl.uniform1f(bass, sound.bass)
      gl.uniform1f(mid, sound.mid)
      gl.uniform1f(treble, sound.treble)
      gl.uniform1f(beat, sound.beat)
      gl.uniform1fv(bands, sound.bands)
      gl.uniform1i(pass, 0)
      gl.uniform1f(firstLayer, 0)
      gl.uniform2f(dimensions, columns / down, rows / down)
      gl.drawElementsInstanced(gl.TRIANGLE_STRIP, body.length, gl.UNSIGNED_SHORT, 0, rails ? 1 : count)
      if (rails) {
        gl.uniform1f(firstLayer, 1)
        gl.uniform2f(dimensions, columns / down, 4)
        gl.drawElementsInstanced(gl.TRIANGLE_STRIP, trim.length, gl.UNSIGNED_SHORT, body.byteLength, count - 1)
      }
      gl.uniform1i(pass, 1)
      gl.depthMask(false)
      gl.drawArrays(gl.POINTS, 0, (shape === 'sea' ? 4200 : 490) / down)
      gl.depthMask(true)
    },
    dispose() {
      gl.useProgram(null)
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    },
  }
}
