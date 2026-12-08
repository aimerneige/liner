import { useEffect, useRef, useState } from 'react'
import { engine } from '../core/engine'
import { hexToRgb } from '../core/color'
import type { Palette } from '../core/types'

interface Props {
  cover?: string
  palette: Palette
  /** 0..2 */
  intensity?: number
  speed?: number
  className?: string
  blur?: number
  saturate?: number
  brightness?: number
  /** 0 = cover-driven, 1 = pure palette mesh */
  meshMix?: number
}

const VS = `#version 300 es
in vec2 p; out vec2 vUv;
void main(){ vUv = p*0.5+0.5; gl_Position = vec4(p,0.,1.); }`

const FS = `#version 300 es
precision highp float;
in vec2 vUv; out vec4 o;
uniform sampler2D uTex; uniform float uT, uBass, uEnergy, uAspect, uMesh, uHasTex;
uniform vec3 uC0, uC1, uC2, uC3;
mat2 rot(float a){ float c=cos(a), s=sin(a); return mat2(c,-s,s,c); }
vec3 sampleCover(vec2 q){ return texture(uTex, fract(q)).rgb; }
float blob(vec2 uv, vec2 c, float r){ return smoothstep(r, 0., length(uv-c)); }
void main(){
  vec2 uv = vUv; vec2 p = (uv-0.5); p.x *= uAspect;
  float t = uT;
  vec3 col = vec3(0.);
  // cover layers: rotated, scaled & domain-warped copies (Apple-like)
  for (int i=0;i<4;i++){
    float fi = float(i);
    vec2 q = p * (0.9 + fi*0.35 - uBass*0.15);
    q = rot(t*(0.07+fi*0.035)*(mod(fi,2.)>0.5?-1.:1.) + fi*1.7) * q;
    q += 0.12*vec2(sin(t*0.31+fi*2.1+q.y*3.), cos(t*0.27+fi*1.3+q.x*3.));
    vec3 c = sampleCover(q + 0.5 + vec2(fi*0.21, fi*0.37));
    float w = 0.6/(1.+fi*0.6);
    col = mix(col, c, w);
  }
  // palette mesh
  vec2 m = p;
  vec3 mesh = uC0 * 0.6;
  mesh = mix(mesh, uC1, blob(m, vec2(sin(t*0.21)*0.5, cos(t*0.17)*0.4), 0.9 + uBass*0.3));
  mesh = mix(mesh, uC2, blob(m, vec2(cos(t*0.13+2.)*0.6, sin(t*0.19+1.)*0.45), 0.8) * 0.85);
  mesh = mix(mesh, uC3, blob(m, vec2(sin(t*0.11+4.)*0.5, cos(t*0.23+3.)*0.5), 0.7) * 0.7);
  col = mix(col, mesh, clamp(uMesh + (1.-uHasTex), 0., 1.));
  col *= 0.85 + uEnergy*0.45;
  // subtle vignette
  col *= 1. - 0.35*dot(uv-0.5, uv-0.5)*2.;
  o = vec4(col, 1.);
}`

export function AmbientBg({
  cover,
  palette,
  intensity = 1,
  speed = 1,
  className,
  blur = 0,
  saturate = 1.6,
  brightness = 0.85,
  meshMix = 0.25,
}: Props) {
  const ref = useRef<HTMLCanvasElement>(null)
  const props = useRef({ palette, intensity, speed, meshMix })
  props.current = { palette, intensity, speed, meshMix }
  const texRef = useRef<{ gl: WebGL2RenderingContext; tex: WebGLTexture; has: boolean } | null>(null)
  // Without working WebGL2 (blocklisted GPU, lost context) fall back to CSS.
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    const gl = cv.getContext('webgl2', { antialias: false, premultipliedAlpha: false, powerPreference: 'low-power' })
    if (!gl || gl.isContextLost()) {
      setFailed(true)
      return
    }
    const onLost = () => setFailed(true)
    cv.addEventListener('webglcontextlost', onLost)
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      return s
    }
    const prog = gl.createProgram()!
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS))
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS))
    gl.linkProgram(prog)
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn('[ambient] WebGL unavailable, using CSS background:', gl.getProgramInfoLog(prog))
      cv.removeEventListener('webglcontextlost', onLost)
      setFailed(true)
      return
    }
    gl.useProgram(prog)
    const buf = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buf)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(prog, 'p')
    gl.enableVertexAttribArray(loc)
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([40, 30, 80, 255]))
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT)
    texRef.current = { gl, tex, has: false }
    const U = (n: string) => gl.getUniformLocation(prog, n)
    const u = {
      t: U('uT'),
      bass: U('uBass'),
      energy: U('uEnergy'),
      aspect: U('uAspect'),
      mesh: U('uMesh'),
      has: U('uHasTex'),
      c: [U('uC0'), U('uC1'), U('uC2'), U('uC3')],
    }
    let time = Math.random() * 100
    let bass = 0
    let lastDraw = 0
    const unsub = engine.subscribe((f) => {
      // render at ~30fps — the CSS blur hides it, and it halves GPU cost
      if (f.now - lastDraw < 32) return
      const dt = (f.now - lastDraw) / 1000
      lastDraw = f.now
      const P = props.current
      const r = cv.getBoundingClientRect()
      const W = 96
      const H = Math.max(16, Math.round((W * r.height) / Math.max(1, r.width)))
      if (cv.width !== W || cv.height !== H) {
        cv.width = W
        cv.height = H
      }
      gl.viewport(0, 0, W, H)
      time += Math.min(dt, 0.1) * P.speed * (0.6 + engine.energy * P.intensity * 1.6)
      bass += (engine.bass * P.intensity - bass) * 0.2
      gl.uniform1f(u.t, time)
      gl.uniform1f(u.bass, bass)
      gl.uniform1f(u.energy, engine.energy * P.intensity)
      gl.uniform1f(u.aspect, r.width / Math.max(1, r.height))
      gl.uniform1f(u.mesh, P.meshMix)
      gl.uniform1f(u.has, texRef.current?.has ? 1 : 0)
      const cols = [P.palette.dark, P.palette.vibrant, P.palette.dominant, P.palette.colors[2] ?? P.palette.muted]
      cols.forEach((c, i) => {
        const [R, G, B] = hexToRgb(c)
        gl.uniform3f(u.c[i], R / 255, G / 255, B / 255)
      })
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    })
    return () => {
      unsub()
      cv.removeEventListener('webglcontextlost', onLost)
      gl.deleteProgram(prog)
      gl.deleteBuffer(buf)
      gl.deleteTexture(tex)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      texRef.current = null
    }
  }, [])

  useEffect(() => {
    const T = texRef.current
    if (!T) return
    if (!cover) {
      T.has = false
      return
    }
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const t = texRef.current
      if (!t) return
      // downscale to small power-of-two for repeat wrapping
      const c = document.createElement('canvas')
      c.width = c.height = 128
      const g = c.getContext('2d')!
      // pre-blur once on the CPU: the shader output is then inherently soft,
      // so no expensive full-screen CSS blur is required.
      g.filter = 'blur(5px) saturate(1.3)'
      g.drawImage(img, -12, -12, 152, 152)
      t.gl.bindTexture(t.gl.TEXTURE_2D, t.tex)
      t.gl.texImage2D(t.gl.TEXTURE_2D, 0, t.gl.RGBA, t.gl.RGBA, t.gl.UNSIGNED_BYTE, c)
      t.has = true
    }
    img.src = cover
  }, [cover])

  if (failed)
    return (
      <div
        className={'ambient-bg ambient-fallback ' + (className ?? '')}
        style={
          {
            '--c0': palette.dark,
            '--c1': palette.vibrant,
            '--c2': palette.dominant,
            filter: `saturate(${saturate}) brightness(${brightness})`,
          } as React.CSSProperties
        }
      >
        {cover && (
          <>
            <img src={cover} alt="" className="af-a" />
            <img src={cover} alt="" className="af-b" />
          </>
        )}
      </div>
    )

  return (
    <canvas
      ref={ref}
      className={'ambient-bg ' + (className ?? '')}
      style={{ filter: `${blur ? `blur(${blur}px) ` : ''}saturate(${saturate}) brightness(${brightness})` }}
    />
  )
}
