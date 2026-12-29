import { useEffect, useRef, type CSSProperties } from 'react'
import * as THREE from 'three'
import { engine } from '../core/engine'
import { computeState, wordProgress } from '../core/hooks'
import type { LyricLine } from '../core/types'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import { useT } from '../../i18n'
import './space.css'
import { useLyricFonts, withLang } from '../components/Tr'

const TEX_W = 1600
const TEX_H = 440
/** the romanization's height between a line and its translation, in the line's font size */
const ROMAN_ROOM = 0.48
const PLANE_W = 12
const PLANE_H = (PLANE_W * TEX_H) / TEX_W

interface WordBox {
  x: number
  y: number
  w: number
  text: string
}

interface Card {
  line: LyricLine
  mesh: THREE.Mesh
  tex: THREE.CanvasTexture
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  boxes: WordBox[]
  fontPx: number
  lastSig: string
}

function linePos(i: number) {
  return new THREE.Vector3(Math.sin(i * 0.82) * 4, 0, -i * 15)
}

export default function SpaceStyle({ track, lyrics, palette, accent, settings }: StyleProps) {
  const t = useT()
  const mount = useRef<HTMLDivElement>(null)
  const { font, trFont, trLang } = useLyricFonts(settings)
  const P = useRef({ lyrics, palette, accent, settings, font, trFont, trLang })
  P.current = { lyrics, palette, accent, settings, font, trFont, trLang }

  useEffect(() => {
    const el = mount.current!
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' })
    if (!context) return // Keep the instrumental contour fallback visible.
    const renderer = new THREE.WebGLRenderer({ canvas, context })
    const dprCap = P.current.settings.perf === 'high' ? 2 : P.current.settings.perf === 'balanced' ? 1.25 : 1
    renderer.setPixelRatio(Math.min(devicePixelRatio, dprCap))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    el.appendChild(renderer.domElement)
    const scene = new THREE.Scene()
    const bgColor = new THREE.Color(P.current.palette.dark).multiplyScalar(0.35)
    scene.background = bgColor
    scene.fog = new THREE.FogExp2(bgColor.getHex(), 0.018)
    const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 600)
    camera.position.set(0, 0, 14)

    /* ---------------- stars ---------------- */
    const N = P.current.settings.perf === 'eco' ? 2500 : 6000
    const pos = new Float32Array(N * 3)
    const seed = new Float32Array(N)
    for (let i = 0; i < N; i++) {
      const r = 4 + Math.pow(Math.random(), 0.6) * 60
      const a = Math.random() * Math.PI * 2
      pos[i * 3] = Math.cos(a) * r
      pos[i * 3 + 1] = Math.sin(a) * r * 0.7
      pos[i * 3 + 2] = -Math.random() * 300
      seed[i] = Math.random()
    }
    const sg = new THREE.BufferGeometry()
    sg.setAttribute('position', new THREE.BufferAttribute(pos, 3))
    sg.setAttribute('seed', new THREE.BufferAttribute(seed, 1))
    const starMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uTravel: { value: 0 },
        uCamZ: { value: 0 },
        uMouse: { value: new THREE.Vector2(9, 9) },
        uBeat: { value: 0 },
        uWarp: { value: 0 },
        uC1: { value: new THREE.Color(P.current.palette.light) },
        uC2: { value: new THREE.Color(P.current.accent) },
        uPx: { value: renderer.getPixelRatio() },
      },
      vertexShader: `
        attribute float seed;
        uniform float uTime, uTravel, uCamZ, uBeat, uPx, uWarp;
        uniform vec2 uMouse;
        varying float vSeed; varying float vFade;
        varying vec2 vAxis;
        varying float vStretch;
        void main(){
          vec3 p = position;
          // wrap stars in a 300-unit tunnel that follows the camera
          float z = mod(p.z + uTravel - uCamZ, 300.0) - 280.0 + uCamZ;
          p.z = z;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          // cursor repulsion in screen space
          vec2 ndc = gl_Position.xy / gl_Position.w;
          vec2 d = ndc - uMouse;
          float r = length(d);
          float push = (1.0 - smoothstep(0.0, 0.32, r)) * 0.18;
          ndc += normalize(d + 1e-5) * push;
          gl_Position.xy = ndc * gl_Position.w;
          float tw = 0.65 + 0.35 * sin(uTime * (1.0 + seed * 3.0) + seed * 40.0);
          vAxis = normalize(vec2(mv.x, -mv.y) + 1e-5);
          vStretch = 1.0 + uWarp * min(1.0, length(ndc)) * (2.0 + 4.0 * seed);
          float size = (1.2 + seed * 2.6) * (1.0 + uBeat * 0.8) * tw * uPx;
          gl_PointSize = min(64.0, size * vStretch * 60.0 / max(4.0, -mv.z));
          vSeed = seed;
          vFade = smoothstep(-260.0, -60.0, mv.z) * (1.0 - smoothstep(-6.0, -0.5, mv.z));
        }`,
      fragmentShader: `
        uniform vec3 uC1, uC2; varying float vSeed; varying float vFade;
        varying vec2 vAxis;
        varying float vStretch;
        void main(){
          vec2 c = gl_PointCoord - 0.5;
          float d = length(vec2(dot(c, vAxis), dot(c, vec2(-vAxis.y, vAxis.x)) * vStretch));
          float a = 1.0 - smoothstep(0.0, 0.5, d);
          a = a * a;
          vec3 col = mix(uC1, uC2, step(0.82, vSeed));
          gl_FragColor = vec4(col * a * 1.4, a * vFade);
        }`,
    })
    const stars = new THREE.Points(sg, starMat)
    stars.frustumCulled = false
    scene.add(stars)

    /* ---------------- nebula sprites ---------------- */
    const nebTex = (() => {
      const c = document.createElement('canvas')
      c.width = c.height = 256
      const g = c.getContext('2d')!
      const rg = g.createRadialGradient(128, 128, 0, 128, 128, 128)
      rg.addColorStop(0, 'rgba(255,255,255,0.9)')
      rg.addColorStop(0.35, 'rgba(255,255,255,0.25)')
      rg.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = rg
      g.fillRect(0, 0, 256, 256)
      return new THREE.CanvasTexture(c)
    })()
    const nebulae: THREE.Sprite[] = []
    const nebColors = [
      P.current.palette.vibrant,
      P.current.palette.colors[1] ?? P.current.accent,
      P.current.accent,
      P.current.palette.dominant,
    ]
    for (let i = 0; i < 7; i++) {
      const m = new THREE.SpriteMaterial({
        map: nebTex,
        color: new THREE.Color(nebColors[i % nebColors.length]),
        transparent: true,
        opacity: 0.22,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
      const s = new THREE.Sprite(m)
      s.scale.setScalar(60 + Math.random() * 60)
      s.userData.off = new THREE.Vector3((Math.random() - 0.5) * 120, (Math.random() - 0.5) * 60, -90 - Math.random() * 80)
      scene.add(s)
      nebulae.push(s)
    }

    /* ---------------- glow behind active line ---------------- */
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: nebTex,
        color: new THREE.Color(P.current.accent),
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    )
    glow.scale.set(PLANE_W * 1.6, PLANE_H * 2.2, 1)
    scene.add(glow)

    /* ---------------- lyric cards ---------------- */
    const cards = new Map<number, Card>()
    const cardGeo = new THREE.PlaneGeometry(PLANE_W, PLANE_H)
    let fontStack = P.current.font
    let layoutSig = ''

    const layout = (card: Card) => {
      const { ctx, line } = card
      const maxW = TEX_W * 0.88
      let fontPx = Math.min(128, 112 * P.current.settings.fontScale)
      const weight = 800 + (P.current.settings.weight ?? 0) * 100
      let boxes: WordBox[] = []
      for (let attempt = 0; attempt < 20; attempt++) {
        ctx.font = `${weight} ${fontPx}px ${fontStack}`
        boxes = []
        const rows: WordBox[][] = [[]]
        let x = 0
        for (const w of line.words) {
          const t = w.text
          const width = ctx.measureText(t).width
          if (x + ctx.measureText(t.trimEnd()).width > maxW && rows[rows.length - 1].length) {
            rows.push([])
            x = 0
          }
          rows[rows.length - 1].push({ x, y: 0, w: ctx.measureText(t.trimEnd()).width, text: t.trimEnd() })
          x += width
        }
        const { showRoman, showTranslation } = P.current.settings
        const lh = fontPx * 1.18
        const total = rows.length * lh + (showRoman && line.romanization ? fontPx * ROMAN_ROOM : 0) + (showTranslation && line.translation ? fontPx * 0.62 : 0)
        if (rows.length <= 2 && total <= TEX_H * 0.96 && rows.every((row) => row.every((b) => b.w <= maxW))) {
          let y0 = (TEX_H - total) / 2 + fontPx * 0.92
          for (const row of rows) {
            const rw = row.length ? row[row.length - 1].x + row[row.length - 1].w : 0
            const off = (TEX_W - rw) / 2
            for (const b of row) boxes.push({ ...b, x: b.x + off, y: y0 })
            y0 += lh
          }
          break
        }
        fontPx *= 0.84
      }
      card.boxes = boxes
      card.fontPx = fontPx
    }

    const draw = (card: Card, t: number, active: boolean) => {
      const { ctx, line, boxes, fontPx } = card
      const sig = !active ? 'idle' : line.wordTimed ? line.words.map((w) => wordProgress(w, t).toFixed(2)).join() : 'lit'
      if (sig === card.lastSig) return
      card.lastSig = sig
      const weight = 800 + (P.current.settings.weight ?? 0) * 100
      ctx.clearRect(0, 0, TEX_W, TEX_H)
      ctx.font = `${weight} ${fontPx}px ${fontStack}`
      ctx.textBaseline = 'alphabetic'
      // base
      ctx.shadowBlur = 0
      ctx.fillStyle = active ? 'rgba(225,235,255,0.56)' : 'rgba(255,255,255,0.85)'
      for (const b of boxes) ctx.fillText(b.text, b.x, b.y)
      if (active) {
        ctx.save()
        ctx.shadowColor = P.current.accent
        ctx.shadowBlur = 12
        ctx.fillStyle = '#ffffff'
        line.words.forEach((w, i) => {
          const b = boxes[i]
          if (!b) return
          const p = wordProgress(w, t)
          if (p <= 0) return
          ctx.save()
          ctx.beginPath()
          ctx.rect(b.x - 4, b.y - fontPx, b.w * p + 8, fontPx * 1.4)
          ctx.clip()
          ctx.fillText(b.text, b.x, b.y)
          ctx.restore()
          if (p < 1) {
            // A small star tracks the leading edge in the card's own plane.
            ctx.beginPath()
            ctx.arc(b.x + b.w * p, b.y + fontPx * 0.16, fontPx * 0.045, 0, 2 * Math.PI)
            ctx.fill()
          }
        })
        ctx.restore()
      }
      const { showRoman, showTranslation } = P.current.settings
      const roman = showRoman && line.romanization
      const lastY = boxes.length ? boxes[boxes.length - 1].y : TEX_H / 2
      if (roman) {
        ctx.font = `500 ${fontPx * 0.36}px ${fontStack}`
        ctx.fillStyle = 'rgba(255,255,255,0.62)'
        ctx.textAlign = 'center'
        ctx.fillText(roman, TEX_W / 2, lastY + fontPx * 0.62, TEX_W * 0.9)
        ctx.textAlign = 'left'
      }
      if (line.translation && showTranslation) {
        ctx.font = `600 ${fontPx * 0.48}px ${P.current.trFont}`
        ctx.fillStyle = 'rgba(255,255,255,0.7)'
        ctx.textAlign = 'center'
        withLang(ctx, P.current.trLang, () => ctx.fillText(line.translation!, TEX_W / 2, lastY + fontPx * (roman ? 0.76 + ROMAN_ROOM : 0.76), TEX_W * 0.9))
        ctx.textAlign = 'left'
      }
      card.tex.needsUpdate = true
    }

    const makeCard = (i: number, line: LyricLine): Card => {
      const canvas = document.createElement('canvas')
      canvas.width = TEX_W
      canvas.height = TEX_H
      const ctx = canvas.getContext('2d')!
      const tex = new THREE.CanvasTexture(canvas)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.generateMipmaps = false
      tex.minFilter = THREE.LinearFilter
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide })
      const mesh = new THREE.Mesh(cardGeo, mat)
      const p = linePos(i)
      mesh.position.copy(p)
      mesh.rotation.y = -Math.sin(i * 0.82) * 0.14
      mesh.rotation.z = Math.sin(i * 1.3) * 0.04
      mesh.userData.index = i
      mat.opacity = 0
      scene.add(mesh)
      const card: Card = { line, mesh, tex, canvas, ctx, boxes: [], fontPx: 100, lastSig: '' }
      layout(card)
      return card
    }
    const dropCard = (i: number) => {
      const c = cards.get(i)
      if (!c) return
      scene.remove(c.mesh)
      c.tex.dispose()
      ;(c.mesh.material as THREE.Material).dispose()
      cards.delete(i)
    }

    /* ---------------- interaction ---------------- */
    const mouse = new THREE.Vector2(9, 9)
    const center = new THREE.Vector2()
    const mouseSmooth = new THREE.Vector2()
    const onMove = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect()
      mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    }
    const onLeave = () => mouse.set(9, 9)
    const ray = new THREE.Raycaster()
    const onClick = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect()
      const m = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
      ray.setFromCamera(m, camera)
      const hits = ray.intersectObjects([...cards.values()].filter((c) => c.mesh.visible).map((c) => c.mesh))
      if (hits[0]) {
        const i = hits[0].object.userData.index as number
        const line = P.current.lyrics?.lines[i]
        if (line) seekToLine(line)
      }
    }
    renderer.domElement.addEventListener('pointermove', onMove)
    renderer.domElement.addEventListener('pointerleave', onLeave)
    renderer.domElement.addEventListener('click', onClick)

    const resize = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (!w || !h) return
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.fov = w < h ? 72 : 55
      camera.updateProjectionMatrix()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(el)

    let travel = 0
    let focus = -1
    const camPos = new THREE.Vector3(0, 0, 14)
    const look = new THREE.Vector3(0, 0, 0)
    const refreshFonts = () => {
      for (const c of cards.values()) {
        layout(c)
        c.lastSig = ''
      }
    }
    document.fonts.addEventListener('loadingdone', refreshFonts)

    const unsub = engine.subscribe((f) => {
      const { lyrics, settings } = P.current
      const lines = lyrics?.lines ?? []
      const st = computeState(lyrics, f.t)
      const sigNow = `${P.current.font}|${P.current.trFont}|${settings.showTranslation}|${settings.showRoman}|${settings.weight}|${settings.fontScale}|${P.current.accent}`
      if (sigNow !== layoutSig) {
        layoutSig = sigNow
        fontStack = P.current.font
        refreshFonts()
      }
      const I = settings.intensity
      // continuous focus: blends toward the next line as the gap closes
      let target = Math.max(0, st.index)
      if (I && st.index >= 0 && st.gap && lines[st.index + 1]) {
        const a = lines[st.index].end
        const b = lines[st.index + 1].start
        const k = Math.min(1, Math.max(0, (f.t - a) / Math.max(0.3, b - a)))
        target = st.index + k * k * (3 - 2 * k)
      }
      const jump = focus < 0 || Math.abs(target - focus) > 1.45 || !I
      if (jump) focus = target
      const warp = Math.min(1, Math.abs(target - focus) * 2.5) * I
      focus += (target - focus) * (1 - Math.exp(-f.dt * 7))

      // maintain a window of cards around the focus
      const lo = Math.max(0, Math.floor(focus) - 1)
      const hi = Math.min(lines.length - 1, Math.floor(focus) + 3)
      for (const k of [...cards.keys()]) if (k < lo || k > hi || cards.get(k)!.line !== lines[k]) dropCard(k)
      for (let i = lo; i <= hi; i++) if (!cards.has(i)) cards.set(i, makeCard(i, lines[i]))

      // camera flight along the path
      const a = linePos(Math.floor(focus))
      const b = linePos(Math.floor(focus) + 1)
      const fp = a.lerp(b, focus - Math.floor(focus))
      mouseSmooth.lerp(mouse.x > 5 ? center : mouse, Math.min(1, f.dt * 2.5))
      // Frame the entire card on portrait screens. Settle directly on a seek.
      const sway = Math.sin(f.now / 4200) * 0.45 * I
      const halfHeight = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
      const distance = Math.max(9.3, PLANE_W * 0.58 / (camera.aspect * halfHeight))
      camPos.set(
        fp.x * 0.88 + mouseSmooth.x * I + sway,
        mouseSmooth.y * 0.8 * I,
        fp.z + distance - engine.beat * 0.25 * I,
      )
      camera.position.lerp(camPos, jump ? 1 : 1 - Math.exp(-f.dt * 12))
      look.copy(fp)
      look.y = -distance * halfHeight * 0.12
      camera.lookAt(look)
      camera.rotation.z += Math.sin(f.now / 5200) * 0.018 * I + Math.sin(focus * Math.PI) * warp * 0.045

      // cards: depth-of-field via opacity & subtle float
      for (const [i, c] of cards) {
        const d = i - focus
        const mat = c.mesh.material as THREE.MeshBasicMaterial
        const active = i === st.index && !st.gap
        // The next two lines recede below the vocal instead of crossing its baseline.
        const fade = d < 0 ? Math.max(0, 1 + d * 1.8) : Math.max(0, 1 - d / 2.6) ** 2
        mat.opacity = active ? Math.max(0.85, fade) : fade
        c.mesh.visible = mat.opacity > 0.015
        if (!c.mesh.visible) continue
        c.mesh.position.y = -d * (5.6 + Math.max(0, d - 1) * 1.8) + Math.sin(f.now / 1800 + i) * 0.09 * I
        c.mesh.rotation.z = Math.sin(i * 1.3) * (0.012 + Math.min(1, Math.abs(d)) * 0.06)
        const s = active ? 1 + engine.beat * 0.02 * I : 0.94
        c.mesh.scale.setScalar(c.mesh.scale.x + (s - c.mesh.scale.x) * Math.min(1, f.dt * 8))
        draw(c, f.t, active)
      }
      const cur = cards.get(st.index)
      glow.visible = !!cur
      if (cur) {
        glow.position.copy(cur.mesh.position).add(new THREE.Vector3(0, 0, -0.6))
        glow.material.opacity = (st.gap ? 0.08 : 0.28) + engine.beat * 0.25 * I
        glow.material.color.set(P.current.accent)
      }

      // stars travel faster with energy and during interludes
      travel += f.dt * ((4 + engine.energy * 26 + (st.interlude ? 30 : 0)) * I + warp * 45)
      starMat.uniforms.uWarp.value = warp + (st.interlude ? I * 0.45 : 0)
      starMat.uniforms.uTravel.value = travel
      starMat.uniforms.uCamZ.value = camera.position.z
      starMat.uniforms.uTime.value = I ? f.now / 1000 : 0
      starMat.uniforms.uBeat.value = engine.beat * I
      starMat.uniforms.uMouse.value.copy(mouse)
      starMat.uniforms.uC2.value.set(P.current.accent)
      for (const [k, s] of nebulae.entries()) {
        s.position.copy(camera.position).add(s.userData.off as THREE.Vector3)
        s.material.rotation = f.now / (20000 + k * 4000)
        s.material.opacity = 0.16 + engine.bass * 0.18 * I
      }
      renderer.render(scene, camera)
    })

    return () => {
      unsub()
      document.fonts.removeEventListener('loadingdone', refreshFonts)
      ro.disconnect()
      renderer.domElement.removeEventListener('pointermove', onMove)
      renderer.domElement.removeEventListener('pointerleave', onLeave)
      renderer.domElement.removeEventListener('click', onClick)
      for (const k of [...cards.keys()]) dropCard(k)
      cardGeo.dispose()
      sg.dispose()
      starMat.dispose()
      nebTex.dispose()
      nebulae.forEach((s) => s.material.dispose())
      glow.material.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
  }, [settings.perf])

  return (
    <div className="st-space" style={{ '--acc': accent } as CSSProperties}>
      <div className="sx-mount" ref={mount} />
      <div className="sx-vignette" />
      <div className="sx-meta">
        <div className="sx-t">{track.title}</div>
        {track.altTitle && <div className="alt-title">{track.altTitle}</div>}
        <div className="sx-a">{track.artist}</div>
      </div>
      <div className="sx-hint">{t('lyrics.lumina.space.hint')}</div>
      {!lyrics?.lines.length && <NoLyrics track={track} />}
    </div>
  )
}
