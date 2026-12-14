import fragment from './tide.frag?raw'
import { engine } from '../core/engine'
import { hexToRgb } from '../core/color'
import type { Settings } from '../core/store'

const vertex = `#version 300 es
out vec2 uv;
void main() {
  uv = vec2(gl_VertexID == 1 ? 2. : 0., gl_VertexID == 2 ? 2. : 0.);
  gl_Position = vec4(uv * 2. - 1.,0.,1.);
}`

interface Scene {
  settings: Settings
  accent: string
  start?: number
}

/** A single fullscreen triangle. The reflected glyph atlas only changes on reflow or a new line. */
export function createTide(canvas: HTMLCanvasElement, scene: { current: Scene }) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' })
  if (!gl) return
  const program = gl.createProgram()
  if (!program) return
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, src)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('Moon Tide', gl.getProgramInfoLog(program))
    gl.deleteProgram(program)
    return
  }
  gl.useProgram(program)
  const loc = (name: string) => gl.getUniformLocation(program, name)
  const u = {
    time: loc('time'),
    size: loc('size'),
    bass: loc('bass'),
    beat: loc('beat'),
    age: loc('age'),
    tint: loc('tint'),
    strength: loc('strength'),
    touch: loc('touch'),
  }
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  const mask = document.createElement('canvas')
  const ctx = mask.getContext('2d')!
  let dirty = true
  let width = 1
  let height = 1
  const resize = () => {
    const { perf } = scene.current.settings
    width = Math.max(1, canvas.clientWidth)
    height = Math.max(1, canvas.clientHeight)
    const pixels = perf === 'eco' ? 310000 : perf === 'balanced' ? 700000 : 1650000
    const scale = Math.min(devicePixelRatio, Math.sqrt(pixels / (width * height)))
    const w = Math.round(width * scale)
    const h = Math.round(height * scale)
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w
      canvas.height = h
    }
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.uniform2f(u.size, width, height)
    dirty = true
  }
  const reflect = (line?: HTMLElement | null) => {
    const scale = Math.min(1.5, 1536 / width)
    mask.width = Math.ceil(width * scale)
    mask.height = Math.ceil((height * scale) / 4)
    if (line) {
      ctx.scale(scale, scale)
      const css = getComputedStyle(line)
      ctx.font = `${css.fontWeight} ${css.fontSize} ${css.fontFamily}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = '#fff'
      const left = (width - line.offsetWidth) / 2
      const top = height / 4 - line.offsetHeight - 3
      for (const w of line.querySelectorAll<HTMLElement>('.w')) {
        ctx.fillText(
          w.textContent ?? '',
          left + w.offsetLeft + w.offsetWidth / 2,
          top + w.offsetTop + w.offsetHeight / 2,
        )
      }
    }
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask)
    dirty = true
  }
  resize()
  reflect()
  const tap = { x: 0, y: 0, start: -Infinity }
  const ripple = (e: PointerEvent) => {
    const bounds = canvas.getBoundingClientRect()
    const y = 1 - (e.clientY - bounds.top) / bounds.height
    if (y >= 0.44 || !scene.current.settings.intensity) return
    tap.x = (e.clientX - bounds.left) / bounds.width
    tap.y = y
    tap.start = performance.now()
  }
  canvas.addEventListener('pointerdown', ripple)
  let previous = -1
  let lastDraw = -Infinity
  const stop = engine.subscribe(({ now, t }) => {
    const { settings, accent, start } = scene.current
    const intensity = settings.intensity
    const age = intensity ? Math.max(0, (now - tap.start) / 1000) : 2
    const idle = !intensity || (previous === t && lastDraw >= tap.start + 2000)
    if (!dirty && idle) return
    if (!dirty && now - lastDraw < (settings.perf === 'eco' ? 64 : 32)) return
    dirty = false
    previous = t
    lastDraw = now
    const [r, g, b] = hexToRgb(accent)
    gl.uniform3f(u.tint, r / 255, g / 255, b / 255)
    gl.uniform3f(u.touch, tap.x, tap.y, Math.min(2, age))
    gl.uniform1f(u.time, intensity ? engine.mediaTime : 0)
    gl.uniform1f(u.age, start === undefined || t < start ? 10 : t - start)
    gl.uniform1f(u.strength, intensity)
    gl.uniform1f(u.bass, engine.bass * intensity)
    gl.uniform1f(u.beat, engine.beat * intensity)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  })
  return {
    resize,
    reflect,
    dispose() {
      stop()
      canvas.removeEventListener('pointerdown', ripple)
      gl.deleteTexture(texture)
      gl.deleteProgram(program)
    },
  }
}
