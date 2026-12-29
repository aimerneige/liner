import { useEffect, useRef, useState, type CSSProperties } from 'react'
import * as THREE from 'three'
import { useT } from '../../i18n'
import { engine } from '../core/engine'
import { clamp01, computeState, useLyricState, wordProgress } from '../core/hooks'
import type { LyricLine } from '../core/types'
import { agentLabel, NoLyrics, seekToLine, type StyleProps } from './common'
import {
  ARC_RADIUS,
  ARC_SPAN,
  CRYSTAL_BASE,
  FLOOR_Y,
  arcPointOnRibbon,
  computeLeadUV,
  computeMirroredCameraPose,
  createArcRibbonGeometry,
  createCrystalGeometry,
  formatLyricTokens,
  type WordBox,
} from './prismMath'
import './prism.css'
import { Tr, useLyricFonts, withLang } from '../components/Tr'

const CARD_H = 2.15
const BEAM_SEGS = 22

interface LyricArcCard {
  index: number
  line: LyricLine
  group: THREE.Group
  glassMesh: THREE.Mesh
  glassMat: THREE.ShaderMaterial
  textMesh: THREE.Mesh
  textMat: THREE.MeshBasicMaterial
  tex: THREE.CanvasTexture
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  boxes: WordBox[]
  bgBoxes: WordBox[]
  fontPx: number
  bgFontPx: number
  lastSig: string
}

function makeFallbackDataTexture(): THREE.DataTexture {
  const data = new Uint8Array([28, 34, 62, 255])
  const tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

const ENV_GLSL = /* glsl */ `
  vec3 spectralWheel(float t) {
    return 0.55 + 0.45 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67)));
  }
  vec3 prismEnv(vec3 dir, vec3 cDark, vec3 cDom, vec3 cVib, vec3 cAcc, float time, float dispersionShift) {
    float y = clamp(dir.y, -1.0, 1.0);
    vec3 base = mix(cDark * 0.45, cDom * 0.9, smoothstep(-0.6, 0.35, y));
    float az = atan(dir.z, dir.x);
    vec3 specHue = mix(spectralWheel(az / 6.28318 + dispersionShift + time * 0.06), cAcc, 0.38);
    float ribbon1 = pow(max(0.0, sin(az * 2.0 + time * 0.55 + y * 3.2 + dispersionShift * 3.5)), 3.5) * smoothstep(-0.35, 0.75, y);
    float ribbon2 = pow(max(0.0, cos(az * 3.0 - time * 0.42 - y * 2.4 - dispersionShift * 2.8)), 4.5) * (1.0 - abs(y - 0.15));
    // Studio softbox highlights for razor-sharp gem facets
    float softTop = smoothstep(0.68, 0.95, y) * 1.65;
    float keyStrip = smoothstep(0.84, 0.985, dot(normalize(dir), normalize(vec3(0.58, 0.62, 0.52)))) * 2.4;
    float rimStrip = smoothstep(0.86, 0.99, dot(normalize(dir), normalize(vec3(-0.74, 0.32, -0.58)))) * 1.85;
    return base + mix(cVib, specHue, 0.58) * ribbon1 * 1.35 + specHue * ribbon2 * 1.4 + vec3(0.96, 0.99, 1.0) * (softTop + keyStrip) + specHue * rimStrip;
  }
`

export default function PrismStyle({ track, lyrics, palette, accent, settings }: StyleProps) {
  const t = useT()
  const mount = useRef<HTMLDivElement>(null)
  const { font, trFont, trLang } = useLyricFonts(settings)
  const live = useRef({ track, lyrics, palette, accent, settings, font, trFont, trLang })
  live.current = { track, lyrics, palette, accent, settings, font, trFont, trLang }

  const [webglFailed, setWebglFailed] = useState(false)
  const [orbited, setOrbited] = useState(false)
  const resetOrbitRef = useRef<(() => void) | null>(null)
  const coverHandlerRef = useRef<((tex: THREE.Texture | null) => void) | null>(null)
  const fallbackState = useLyricState(webglFailed ? lyrics : undefined)

  useEffect(() => {
    const el = mount.current
    if (!el) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: settings.perf !== 'eco',
        alpha: false,
        powerPreference: 'high-performance',
      })
    } catch {
      setWebglFailed(true)
      return
    }

    const perf = settings.perf
    const dprCap = perf === 'high' ? 2 : perf === 'balanced' ? 1.35 : 1
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.setClearColor(0x03040a, 1)
    el.appendChild(renderer.domElement)

    const texW = perf === 'high' ? 1600 : perf === 'balanced' ? 1280 : 1024
    const texH = Math.round(texW * 0.285)
    const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1)

    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 220)
    camera.position.set(0, 0.9, 11.4)
    const mirrorCam = new THREE.PerspectiveCamera(50, 1, 0.1, 220)

    const useMirrorPass = perf !== 'eco'
    const mirrorScale = perf === 'high' ? 0.62 : 0.44
    const mirrorRT = useMirrorPass
      ? new THREE.WebGLRenderTarget(512, 320, {
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          type: THREE.UnsignedByteType,
          depthBuffer: true,
        })
      : null

    const dummyCover = makeFallbackDataTexture()
    let activeCoverTex: THREE.Texture = dummyCover
    let hasCover = 0

    /* ==================== 1. Atmospheric Sky & Spectral Aurora Dome ==================== */
    const skyGeo = new THREE.SphereGeometry(92, 32, 20)
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uDark: { value: new THREE.Color(palette.dark) },
        uDom: { value: new THREE.Color(palette.dominant) },
        uVib: { value: new THREE.Color(palette.vibrant) },
        uAcc: { value: new THREE.Color(accent) },
        uDim: { value: settings.bgDim },
        uMode: { value: 0 },
        uEnergy: { value: 0 },
        uBeat: { value: 0 },
        uCover: { value: dummyCover },
        uHasCover: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uDim, uMode, uEnergy, uBeat, uHasCover;
        uniform vec3 uDark, uDom, uVib, uAcc;
        uniform sampler2D uCover;
        varying vec3 vDir;

        void main() {
          vec3 d = normalize(vDir);
          float h = d.y;
          vec3 voidCol = mix(vec3(0.012, 0.015, 0.032), uDark * 0.42, 0.55);
          if (uMode > 1.5) {
            // Solid obsidian studio mode
            vec3 col = mix(voidCol, voidCol + uDom * 0.08, smoothstep(-0.2, 0.5, h));
            gl_FragColor = vec4(col * (1.0 - uDim * 0.82), 1.0);
            return;
          }
          float az = atan(d.x, -d.z);
          float w1 = sin(az * 2.5 + uTime * 0.32 + sin(az * 1.3 - uTime * 0.21) * 1.4);
          float w2 = cos(az * 3.6 - uTime * 0.26 + sin(h * 5.0 + uTime * 0.4));
          float band = exp(-pow((h - 0.19 - w1 * 0.07) * 5.2, 2.0));
          float band2 = exp(-pow((h - 0.34 - w2 * 0.06) * 6.5, 2.0));

          // Below horizon smoothly sinks into deep obsidian to match the mirror floor
          float aboveHorizon = smoothstep(-0.08, 0.08, h);
          vec3 col = mix(voidCol, uDom * 0.42, smoothstep(-0.04, 0.38, h) * (1.0 - smoothstep(0.42, 0.92, h)));
          col += uVib * band * (0.26 + uEnergy * 0.34) * aboveHorizon;
          col += mix(uAcc, vec3(0.28, 0.88, 1.0), 0.32) * band2 * (0.22 + uBeat * 0.22) * aboveHorizon;

          // Seamless horizon mist shared with the obsidian floor edge
          float horizon = exp(-abs(h + 0.015) * 14.0);
          vec3 mistHue = mix(uDom * 0.7, mix(uAcc, vec3(0.24, 0.78, 1.0), 0.35), 0.5 + 0.5 * sin(az * 1.6 + uTime * 0.4));
          col += mistHue * horizon * (0.16 + uEnergy * 0.18);

          if (uMode > 0.5 && uHasCover > 0.5) {
            vec2 cuv = vec2(clamp(az / 3.14159 * 0.65 + 0.5, 0.02, 0.98), clamp(h * 0.85 + 0.38, 0.02, 0.98));
            vec3 cov = (
              texture2D(uCover, cuv).rgb +
              texture2D(uCover, clamp(cuv + vec2(0.035, 0.02), 0.01, 0.99)).rgb +
              texture2D(uCover, clamp(cuv - vec2(0.035, 0.02), 0.01, 0.99)).rgb
            ) / 3.0;
            float mask = smoothstep(-0.18, 0.22, h) * (1.0 - smoothstep(0.45, 0.88, h));
            col = mix(col, cov * 0.62 + col * 0.5, mask * 0.72);
          }

          col *= (1.0 - uDim * 0.84);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
    const skyMesh = new THREE.Mesh(skyGeo, skyMat)
    skyMesh.renderOrder = -10
    scene.add(skyMesh)

    /* ==================== 2. Chromatic Dispersion Crystal & Gyroscope Gimbals ==================== */
    const crystalRig = new THREE.Group()
    crystalRig.position.set(CRYSTAL_BASE.x, CRYSTAL_BASE.y, CRYSTAL_BASE.z)
    scene.add(crystalRig)

    // Soft radial aura sprite behind the crystal
    const haloCanvas = document.createElement('canvas')
    haloCanvas.width = haloCanvas.height = 256
    {
      const g = haloCanvas.getContext('2d')!
      const rg = g.createRadialGradient(128, 128, 0, 128, 128, 128)
      rg.addColorStop(0, 'rgba(255,255,255,0.95)')
      rg.addColorStop(0.22, 'rgba(180,235,255,0.48)')
      rg.addColorStop(0.55, 'rgba(120,160,255,0.14)')
      rg.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = rg
      g.fillRect(0, 0, 256, 256)
    }
    const haloTex = new THREE.CanvasTexture(haloCanvas)
    const crystalHaloMat = new THREE.SpriteMaterial({
      map: haloTex,
      color: new THREE.Color(accent),
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const crystalHalo = new THREE.Sprite(crystalHaloMat)
    crystalHalo.scale.setScalar(4.8)
    crystalHalo.position.set(0, 0, -0.35)
    crystalRig.add(crystalHalo)

    const crystalGroup = new THREE.Group()
    crystalRig.add(crystalGroup)

    // Inner album-essence plasma core visible through the crystal facets
    const coreGeo = new THREE.IcosahedronGeometry(0.41, 3)
    const coreMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBeat: { value: 0 },
        uVib: { value: new THREE.Color(palette.vibrant) },
        uAcc: { value: new THREE.Color(accent) },
        uCover: { value: dummyCover },
        uHasCover: { value: 0 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime, uBeat;
        varying vec3 vNormalW;
        varying vec3 vPosL;
        varying vec2 vUv;
        void main() {
          vUv = uv;
          vPosL = position;
          float pulse = 1.0 + uBeat * 0.14 + 0.045 * sin(uTime * 3.2 + position.y * 5.0);
          vec3 p = position * pulse;
          vNormalW = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uBeat, uHasCover;
        uniform vec3 uVib, uAcc;
        uniform sampler2D uCover;
        varying vec3 vNormalW;
        varying vec3 vPosL;
        varying vec2 vUv;
        void main() {
          float swirl = 0.5 + 0.5 * sin(vPosL.x * 7.0 - uTime * 2.4 + cos(vPosL.z * 6.0 + uTime * 1.9));
          vec3 plasma = mix(uVib, uAcc, swirl);
          if (uHasCover > 0.5) {
            vec2 spUv = vec2(atan(vPosL.z, vPosL.x) / 6.28318 + 0.5, vPosL.y * 1.1 + 0.5);
            vec3 cov = texture2D(uCover, clamp(spUv, 0.02, 0.98)).rgb;
            plasma = mix(plasma, cov * 1.35, 0.55);
          }
          vec3 V = normalize(cameraPosition);
          float rim = 1.0 - max(0.0, dot(normalize(vNormalW), V));
          vec3 col = plasma * (1.15 + uBeat * 0.65) + vec3(1.0) * pow(1.0 - rim, 2.2) * (0.65 + uBeat * 0.45);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
    const coreMesh = new THREE.Mesh(coreGeo, coreMat)
    coreMesh.renderOrder = 1
    crystalGroup.add(coreMesh)

    // Outer faceted quartz double-crown crystal (BackSide internal caustics + FrontSide Cauchy RGB dispersion)
    const crystalGeo = createCrystalGeometry(0.92, 1.32, 8)
    const makeCrystalShader = (isBack: boolean) =>
      new THREE.ShaderMaterial({
        side: isBack ? THREE.BackSide : THREE.FrontSide,
        transparent: true,
        depthWrite: !isBack,
        blending: isBack ? THREE.AdditiveBlending : THREE.NormalBlending,
        uniforms: {
          uTime: { value: 0 },
          uBeat: { value: 0 },
          uEnergy: { value: 0 },
          uDark: { value: new THREE.Color(palette.dark) },
          uDom: { value: new THREE.Color(palette.dominant) },
          uVib: { value: new THREE.Color(palette.vibrant) },
          uAcc: { value: new THREE.Color(accent) },
        },
        vertexShader: /* glsl */ `
          attribute vec3 aBary;
          uniform float uBeat;
          varying vec3 vWorldPos;
          varying vec3 vWorldNormal;
          varying vec3 vBary;
          varying float vLocalY;
          void main() {
            vBary = aBary;
            vLocalY = position.y;
            vec3 p = position * (1.0 + uBeat * 0.045);
            vec4 wp = modelMatrix * vec4(p, 1.0);
            vWorldPos = wp.xyz;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime, uBeat, uEnergy;
          uniform vec3 uDark, uDom, uVib, uAcc;
          varying vec3 vWorldPos;
          varying vec3 vWorldNormal;
          varying vec3 vBary;
          varying float vLocalY;
          ${ENV_GLSL}
          void main() {
            vec3 V = normalize(cameraPosition - vWorldPos);
            vec3 N = normalize(vWorldNormal);
            ${isBack ? 'N = -N;' : ''}

            // 3-wavelength Cauchy chromatic dispersion with true spectral separation
            vec3 rR = refract(-V, N, 0.61);
            vec3 rG = refract(-V, N, 0.67);
            vec3 rB = refract(-V, N, 0.73);
            vec3 refl = reflect(-V, N);

            vec3 disp;
            disp.r = prismEnv(length(rR) > 0.01 ? rR : refl, uDark, uDom, uVib, uAcc, uTime, 0.0).r;
            disp.g = prismEnv(length(rG) > 0.01 ? rG : refl, uDark, uDom, uVib, uAcc, uTime, 0.24).g;
            disp.b = prismEnv(length(rB) > 0.01 ? rB : refl, uDark, uDom, uVib, uAcc, uTime, 0.52).b;

            float ndv = max(0.0, dot(V, N));
            float fresnel = 0.10 + 0.90 * pow(1.0 - ndv, 2.9);
            vec3 envRefl = prismEnv(refl, uDark, uDom, uVib, uAcc, uTime * 0.8, 0.18);

            // Screen-space anti-aliased barycentric crystal ridge bevels with prismatic fire
            vec3 dB = fwidth(vBary);
            vec3 smoothB = smoothstep(vec3(0.0), dB * 1.5, vBary);
            float ridge = 1.0 - min(min(smoothB.x, smoothB.y), smoothB.z);
            vec3 spectralEdge = spectralWheel(vLocalY * 0.45 + ndv * 0.85 + uTime * 0.08);
            spectralEdge = mix(spectralEdge, mix(vec3(0.28, 0.95, 1.0), uAcc, 0.45), 0.35);

            ${
              isBack
                ? `
              vec3 backCol = disp * 0.34 + spectralEdge * ridge * 0.18;
              gl_FragColor = vec4(backCol, 0.28);
            `
                : `
              // Bottom apex charges with laser energy
              float apexGlow = smoothstep(-0.55, -1.30, vLocalY) * (0.45 + uEnergy * 0.65 + uBeat * 0.4);
              vec3 col = mix(disp * 0.95, envRefl * 1.28, fresnel);
              col += mix(spectralEdge, vec3(1.0), 0.42) * ridge * (0.62 + uBeat * 0.45);
              col += mix(uAcc, vec3(1.0), 0.55) * apexGlow;
              float alpha = clamp(0.32 + fresnel * 0.54 + ridge * 0.48 + apexGlow * 0.35, 0.0, 0.96);
              gl_FragColor = vec4(col, alpha);
            `
            }
          }
        `,
      })

    const crystalBackMat = makeCrystalShader(true)
    const crystalFrontMat = makeCrystalShader(false)
    const crystalBackMesh = new THREE.Mesh(crystalGeo, crystalBackMat)
    const crystalFrontMesh = new THREE.Mesh(crystalGeo, crystalFrontMat)
    crystalBackMesh.renderOrder = 2
    crystalFrontMesh.renderOrder = 3
    crystalGroup.add(crystalBackMesh, crystalFrontMesh)

    // Three interlocking 3D gyroscope gimbal rings + orbital nodes
    const gimbalGeos: THREE.BufferGeometry[] = []
    const gimbalMats: THREE.ShaderMaterial[] = []
    const extraDisposables: { dispose(): void }[] = []
    const gimbalGroups: THREE.Group[] = []
    const ringRadii = [1.44, 1.72, 2.02]
    const ringTubes = [0.022, 0.018, 0.014]

    ringRadii.forEach((rad, idx) => {
      const grp = new THREE.Group()
      const geo = new THREE.TorusGeometry(rad, ringTubes[idx], 12, 96)
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uBeat: { value: 0 },
          uAcc: { value: new THREE.Color(accent) },
          uVib: { value: new THREE.Color(palette.vibrant) },
          uSeed: { value: idx * 2.094 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uTime, uBeat, uSeed;
          uniform vec3 uAcc, uVib;
          varying vec2 vUv;
          void main() {
            float a = vUv.x * 6.2831853;
            float pulse1 = pow(0.5 + 0.5 * sin(a * 2.0 - uTime * (1.8 + uSeed * 0.25) + uSeed), 6.0);
            float pulse2 = pow(0.5 + 0.5 * cos(a * 3.0 + uTime * 1.15 - uSeed), 10.0);
            vec3 col = mix(uVib * 0.65, uAcc, 0.55) * 0.48 + mix(uAcc, vec3(1.0), 0.65) * (pulse1 * 0.95 + pulse2 * 0.75 + uBeat * 0.4);
            float alpha = 0.28 + pulse1 * 0.52 + pulse2 * 0.35 + uBeat * 0.2;
            gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0));
          }
        `,
      })
      const torus = new THREE.Mesh(geo, mat)
      grp.add(torus)

      // Twin opposing precision nodes on each gimbal ring
      const nodeGeo = new THREE.OctahedronGeometry(0.055 - idx * 0.008, 0)
      const nodeMat = new THREE.MeshBasicMaterial({ color: 0xffffff })
      const n1 = new THREE.Mesh(nodeGeo, nodeMat)
      const n2 = new THREE.Mesh(nodeGeo, nodeMat)
      n1.position.set(rad, 0, 0)
      n2.position.set(-rad, 0, 0)
      grp.add(n1, n2)
      gimbalGeos.push(geo, nodeGeo)
      gimbalMats.push(mat)
      extraDisposables.push(nodeMat)
      gimbalGroups.push(grp)
      crystalRig.add(grp)
    })

    // Tilted optical degree-tick reticle dial around the gimbals
    const dialGeo = new THREE.RingGeometry(2.16, 2.52, 96)
    const dialMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uAcc: { value: new THREE.Color(accent) },
        uEnergy: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vPos;
        void main() {
          vPos = position.xy;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uEnergy;
        uniform vec3 uAcc;
        varying vec2 vPos;
        void main() {
          float r = length(vPos);
          float rn = clamp((r - 2.16) / 0.36, 0.0, 1.0);
          float ang = atan(vPos.y, vPos.x) + uTime * 0.22;
          float minorTicks = smoothstep(0.84, 0.96, cos(ang * 72.0)) * step(0.25, rn) * step(rn, 0.62);
          float majorTicks = smoothstep(0.92, 0.99, cos(ang * 12.0)) * step(0.08, rn) * step(rn, 0.92);
          float innerRim = exp(-abs(rn - 0.08) * 32.0) * 0.45;
          float sweep = pow(0.5 + 0.5 * sin(ang * 2.0 - uTime * 1.4), 5.0);
          float a = (minorTicks * 0.26 + majorTicks * 0.68 + innerRim) * (0.45 + sweep * 0.55 + uEnergy * 0.35);
          vec3 col = mix(uAcc, vec3(0.88, 0.96, 1.0), majorTicks * 0.55);
          gl_FragColor = vec4(col, clamp(a, 0.0, 0.85));
        }
      `,
    })
    const dialMesh = new THREE.Mesh(dialGeo, dialMat)
    dialMesh.rotation.x = Math.PI * 0.42
    dialMesh.rotation.y = 0.18
    crystalRig.add(dialMesh)

    /* ==================== 3. 3D Instanced Acoustic Amphitheater ==================== */
    const pillarCount = perf === 'high' ? 72 : perf === 'balanced' ? 56 : 36
    const pillarGeo = new THREE.CylinderGeometry(0.115, 0.125, 1, 6)
    pillarGeo.translate(0, 0.5, 0) // base sits at y = 0, grows upward
    const capGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.055, 6)

    const pillarLevels = new Float32Array(pillarCount)
    const pillarAzimuths = new Float32Array(pillarCount)
    const pillarSmooth = new Float32Array(pillarCount)
    const peakHeights = new Float32Array(pillarCount)
    const peakVels = new Float32Array(pillarCount)
    for (let i = 0; i < pillarCount; i++) pillarAzimuths[i] = i / Math.max(1, pillarCount - 1)

    const aLevelAttr = new THREE.InstancedBufferAttribute(pillarLevels, 1)
    aLevelAttr.setUsage(THREE.DynamicDrawUsage)
    const aAzAttr = new THREE.InstancedBufferAttribute(pillarAzimuths, 1)
    pillarGeo.setAttribute('aLevel', aLevelAttr)
    pillarGeo.setAttribute('aAz', aAzAttr)

    const pillarMat = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: {
        uDark: { value: new THREE.Color(palette.dark) },
        uDom: { value: new THREE.Color(palette.dominant) },
        uVib: { value: new THREE.Color(palette.vibrant) },
        uAcc: { value: new THREE.Color(accent) },
        uBeat: { value: 0 },
        uOpacity: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute float aLevel;
        attribute float aAz;
        varying float vY;
        varying float vLevel;
        varying float vAz;
        varying vec3 vWorldN;
        varying vec3 vWorldP;
        void main() {
          vY = position.y;
          vLevel = aLevel;
          vAz = aAz;
          #ifdef USE_INSTANCING
            vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
            vWorldN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
          #else
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldN = normalize(mat3(modelMatrix) * normal);
          #endif
          vWorldP = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uDark, uDom, uVib, uAcc;
        uniform float uBeat, uOpacity;
        varying float vY;
        varying float vLevel;
        varying float vAz;
        varying vec3 vWorldN;
        varying vec3 vWorldP;
        void main() {
          if (uOpacity < 0.01) discard;
          vec3 L = normalize(vec3(0.0, 2.4, -1.5) - vWorldP);
          vec3 V = normalize(cameraPosition - vWorldP);
          float diff = 0.42 + 0.58 * max(0.0, dot(normalize(vWorldN), L));
          float fres = pow(1.0 - max(0.0, dot(normalize(vWorldN), V)), 2.5);

          vec3 grad = mix(uDark * 0.75 + vec3(0.03, 0.04, 0.08), uDom, smoothstep(0.0, 0.42, vY));
          grad = mix(grad, mix(uVib, uAcc, 0.45 + 0.45 * sin(vAz * 6.283)), smoothstep(0.32, 0.85, vY));
          float crest = smoothstep(0.84, 1.0, vY);
          vec3 col = grad * diff + mix(uAcc, vec3(1.0), 0.65) * (crest * (0.65 + vLevel * 0.85 + uBeat * 0.35) + fres * 0.25);

          // Distance atmospheric fade so foreground flanks pop in 3D depth
          float distFade = 1.0 - smoothstep(10.0, 22.0, length(cameraPosition - vWorldP)) * 0.35;
          gl_FragColor = vec4(col, clamp((0.72 + crest * 0.26) * distFade * uOpacity, 0.0, 0.96));
        }
      `,
    })
    const pillarsMesh = new THREE.InstancedMesh(pillarGeo, pillarMat, pillarCount)
    pillarsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    scene.add(pillarsMesh)

    const capMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(accent),
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const capsMesh = new THREE.InstancedMesh(capGeo, capMat, pillarCount)
    capsMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    scene.add(capsMesh)

    // Precompute 300° stadium amphitheater positions (leaving front ±32° clear for camera view)
    const pillarBasePos = Array.from({ length: pillarCount }, (_, i) => {
      const u = i / Math.max(1, pillarCount - 1)
      const deg = 32 + u * 296 // 32° -> 180° (rear) -> 328°
      const rad = THREE.MathUtils.degToRad(deg)
      const rearFactor = Math.exp(-(((deg - 180) / 38) ** 2))
      const radius = 8.2 + rearFactor * 1.45
      return {
        x: Math.sin(rad) * radius,
        z: -1.45 + Math.cos(rad) * radius,
        rotY: rad,
        rearScale: 1 - rearFactor * 0.38, // keep dead-center rear low so active lyric stays clean
        // Symmetric FFT mapping: deep bass in rear center (180°), mids on flanks, trebles in foreground wings
        freqNorm: Math.abs(u - 0.5) * 2,
      }
    })
    const dummyObj = new THREE.Object3D()

    /* ==================== 4. Volumetric 3D Prism Laser Beam & Contact Flare ==================== */
    const beamVertCount = (BEAM_SEGS + 1) * 2
    const beamPos = new Float32Array(beamVertCount * 3)
    const beamUv = new Float32Array(beamVertCount * 2)
    const beamIdx: number[] = []
    for (let i = 0; i <= BEAM_SEGS; i++) {
      const v = i / BEAM_SEGS
      beamUv[i * 4] = 0
      beamUv[i * 4 + 1] = v
      beamUv[i * 4 + 2] = 1
      beamUv[i * 4 + 3] = v
      if (i < BEAM_SEGS) {
        const a = i * 2
        beamIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      }
    }
    const beamGeo = new THREE.BufferGeometry()
    const beamPosAttr = new THREE.BufferAttribute(beamPos, 3)
    beamPosAttr.setUsage(THREE.DynamicDrawUsage)
    beamGeo.setAttribute('position', beamPosAttr)
    beamGeo.setAttribute('uv', new THREE.BufferAttribute(beamUv, 2))
    beamGeo.setIndex(beamIdx)

    const beamMat = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uAcc: { value: new THREE.Color(accent) },
        uVib: { value: new THREE.Color(palette.vibrant) },
        uPower: { value: 0 },
        uBeat: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uPower, uBeat;
        uniform vec3 uAcc, uVib;
        varying vec2 vUv;
        void main() {
          if (uPower < 0.01) discard;
          float s = (vUv.x - 0.5) * 2.0; // -1..+1 across ribbon width
          float along = vUv.y;           // 0 at crystal apex -> 1 at lyric contact
          float wave = 0.78 + 0.22 * sin(along * 22.0 - uTime * 16.0);
          float core = exp(-abs(s) * 14.0);
          // Chromatic dispersion fringes flanking the white laser core
          float rFringe = exp(-abs(s + 0.24) * 5.2);
          float gFringe = exp(-abs(s) * 4.8);
          float bFringe = exp(-abs(s - 0.24) * 5.2);
          vec3 disp = vec3(rFringe, gFringe * 0.92, bFringe) * 0.58 + mix(uVib, uAcc, along) * exp(-abs(s) * 3.4) * 0.65;
          vec3 col = disp + vec3(1.0) * core * (1.35 + uBeat * 0.5);
          float endTaper = smoothstep(0.0, 0.06, along) * (0.65 + 0.35 * smoothstep(0.4, 1.0, along));
          gl_FragColor = vec4(col * wave * endTaper * uPower, clamp((core + gFringe * 0.5) * uPower, 0.0, 1.0));
        }
      `,
    })
    const beamMesh = new THREE.Mesh(beamGeo, beamMat)
    beamMesh.frustumCulled = false
    beamMesh.renderOrder = 8
    scene.add(beamMesh)

    // Contact starburst sprite at the active singing character
    const flareMat = new THREE.SpriteMaterial({
      map: haloTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
    const contactFlare = new THREE.Sprite(flareMat)
    contactFlare.renderOrder = 9
    scene.add(contactFlare)

    /* ==================== 5. GPU 3D Prismatic Spark Particles ==================== */
    const particleCount = perf === 'high' ? 240 : perf === 'balanced' ? 140 : 64
    const pPos = new Float32Array(particleCount * 3)
    const pVel = new Float32Array(particleCount * 3)
    const pLife = new Float32Array(particleCount) // 0..1 remaining
    const pMaxLife = new Float32Array(particleCount)
    const pSeed = new Float32Array(particleCount)
    for (let i = 0; i < particleCount; i++) {
      pSeed[i] = Math.random()
      pLife[i] = 0
      pMaxLife[i] = 1
    }
    const pGeo = new THREE.BufferGeometry()
    const pPosAttr = new THREE.BufferAttribute(pPos, 3)
    pPosAttr.setUsage(THREE.DynamicDrawUsage)
    const pLifeAttr = new THREE.BufferAttribute(pLife, 1)
    pLifeAttr.setUsage(THREE.DynamicDrawUsage)
    pGeo.setAttribute('position', pPosAttr)
    pGeo.setAttribute('aLife', pLifeAttr)
    pGeo.setAttribute('aSeed', new THREE.BufferAttribute(pSeed, 1))

    const pMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uAcc: { value: new THREE.Color(accent) },
        uVib: { value: new THREE.Color(palette.vibrant) },
        uPx: { value: renderer.getPixelRatio() },
      },
      vertexShader: /* glsl */ `
        attribute float aLife;
        attribute float aSeed;
        uniform float uPx;
        varying float vLife;
        varying float vSeed;
        void main() {
          vLife = aLife;
          vSeed = aSeed;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float sz = (2.2 + aSeed * 3.8) * sin(clamp(aLife, 0.0, 1.0) * 3.14159) * uPx;
          gl_PointSize = aLife > 0.001 ? min(44.0, sz * 18.0 / max(2.0, -mv.z)) : 0.0;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uAcc, uVib;
        varying float vLife;
        varying float vSeed;
        void main() {
          if (vLife <= 0.001) discard;
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          float a = pow(max(0.0, 1.0 - d * 2.0), 2.2);
          vec3 spec = mix(vec3(1.0, 0.52, 0.86), vec3(0.42, 0.96, 1.0), vSeed);
          vec3 col = mix(mix(uVib, uAcc, vSeed), spec, 0.45) + vec3(1.0) * pow(a, 2.5) * 0.75;
          gl_FragColor = vec4(col, a * min(1.0, vLife * 1.6));
        }
      `,
    })
    const particles = new THREE.Points(pGeo, pMat)
    particles.frustumCulled = false
    particles.renderOrder = 9
    scene.add(particles)

    let pCursor = 0
    const spawnSpark = (x: number, y: number, z: number, vx: number, vy: number, vz: number, lifeSec: number) => {
      const idx = pCursor
      pCursor = (pCursor + 1) % particleCount
      pPos[idx * 3] = x
      pPos[idx * 3 + 1] = y
      pPos[idx * 3 + 2] = z
      pVel[idx * 3] = vx
      pVel[idx * 3 + 1] = vy
      pVel[idx * 3 + 2] = vz
      pLife[idx] = 1
      pMaxLife[idx] = Math.max(0.25, lifeSec)
    }

    /* ==================== 6. Real-Time Planar Mirror Obsidian Floor ==================== */
    const floorGeo = new THREE.PlaneGeometry(76, 76)
    floorGeo.rotateX(-Math.PI / 2)
    const floorMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uBass: { value: 0 },
        uBeat: { value: 0 },
        uEnergy: { value: 0 },
        uDim: { value: settings.bgDim },
        uDark: { value: new THREE.Color(palette.dark) },
        uDom: { value: new THREE.Color(palette.dominant) },
        uVib: { value: new THREE.Color(palette.vibrant) },
        uAcc: { value: new THREE.Color(accent) },
        uMirrorTex: { value: mirrorRT ? mirrorRT.texture : dummyCover },
        uMirrorMat: { value: new THREE.Matrix4() },
        uUseMirror: { value: useMirrorPass ? 1 : 0 },
      },
      vertexShader: /* glsl */ `
        uniform mat4 uMirrorMat;
        varying vec3 vWorldPos;
        varying vec4 vMirrorClip;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          vMirrorClip = uMirrorMat * wp;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime, uBass, uBeat, uEnergy, uUseMirror, uDim;
        uniform vec3 uDark, uDom, uVib, uAcc;
        uniform sampler2D uMirrorTex;
        varying vec3 vWorldPos;
        varying vec4 vMirrorClip;

        void main() {
          vec2 stageXZ = vWorldPos.xz - vec2(0.0, -1.45);
          float r = length(stageXZ);
          float fade = 1.0 - smoothstep(10.0, 34.0, r);

          vec3 V = normalize(cameraPosition - vWorldPos);
          float fresnel = 0.26 + 0.74 * pow(1.0 - max(0.0, V.y), 2.3);

          // Concentric acoustic bass ripples across the obsidian floor
          float wavePhase = r * 4.4 - uTime * 3.8;
          vec2 rDir = stageXZ / max(0.001, r);
          vec2 ripple = rDir * sin(wavePhase) * (0.0024 + uBass * 0.01 + uBeat * 0.0065) * exp(-r * 0.075);

          vec3 reflCol = vec3(0.0);
          if (uUseMirror > 0.5 && vMirrorClip.w > 0.0) {
            vec2 mUv = (vMirrorClip.xy / vMirrorClip.w) * 0.5 + 0.5 + ripple;
            float inBounds = step(0.001, mUv.x) * step(mUv.x, 0.999) * step(0.001, mUv.y) * step(mUv.y, 0.999);
            // 5-tap distance-softened glossy reflection kernel
            float blur = 0.0016 + clamp(r * 0.00026, 0.0, 0.0042);
            vec2 m0 = clamp(mUv, 0.002, 0.998);
            reflCol = inBounds * (
              texture2D(uMirrorTex, m0).rgb * 0.40 +
              texture2D(uMirrorTex, clamp(mUv + vec2(blur, blur * 0.6), 0.002, 0.998)).rgb * 0.15 +
              texture2D(uMirrorTex, clamp(mUv + vec2(-blur, blur * 0.6), 0.002, 0.998)).rgb * 0.15 +
              texture2D(uMirrorTex, clamp(mUv + vec2(blur * 0.6, -blur), 0.002, 0.998)).rgb * 0.15 +
              texture2D(uMirrorTex, clamp(mUv + vec2(-blur * 0.6, -blur), 0.002, 0.998)).rgb * 0.15
            );
          } else {
            float corePool = exp(-r * 0.22) * (0.4 + uEnergy * 0.48);
            reflCol = mix(uDom, uAcc, 0.55) * corePool;
          }

          // Match sky voidCol & subtle horizon mist at far distance so there is zero hard horizon seam
          vec3 voidCol = mix(vec3(0.012, 0.015, 0.032), uDark * 0.42, 0.55) * (1.0 - uDim * 0.84);
          float az = atan(vWorldPos.x, -vWorldPos.z);
          vec3 horizonMist = mix(uDom * 0.5, mix(uAcc, vec3(0.24, 0.78, 1.0), 0.35), 0.5 + 0.5 * sin(az * 1.6 + uTime * 0.4)) * (0.09 + uEnergy * 0.1) * (1.0 - uDim * 0.84);
          vec3 obsidian = mix(voidCol + horizonMist * smoothstep(14.0, 34.0, r), voidCol * 0.82, fade);

          // Micro-etched polar acoustic range rings + radial azimuth lines
          float ringGrid = smoothstep(0.955, 0.998, cos(r * 2.25)) * exp(-r * 0.075);
          float radials = smoothstep(0.988, 0.9995, cos(atan(stageXZ.y, stageXZ.x) * 12.0)) * smoothstep(1.2, 3.0, r) * exp(-r * 0.09);
          float trackRing = exp(-abs(r - 8.25) * 8.0) * (0.32 + uEnergy * 0.36);
          float shockR = mod(uTime * 5.2, 16.0);
          float shock = exp(-abs(r - shockR) * 3.8) * (1.0 - shockR / 16.0) * (0.2 + uBeat * 0.48);

          vec3 etch = mix(mix(uVib, vec3(0.32, 0.9, 1.0), 0.28), uAcc, 0.58) * (ringGrid * 0.15 + radials * 0.1 + trackRing + shock);
          vec3 col = obsidian + reflCol * fresnel * 1.38 * fade + etch * fade;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    })
    const floorMesh = new THREE.Mesh(floorGeo, floorMat)
    floorMesh.position.set(0, FLOOR_Y, 0)
    scene.add(floorMesh)

    /* ==================== 7. Curved 3D Cylindrical Holographic Lyric Carousel ==================== */
    const textRibbonGeo = createArcRibbonGeometry(ARC_RADIUS, ARC_SPAN, CARD_H, 40, 2)
    const glassRibbonGeo = createArcRibbonGeometry(ARC_RADIUS + 0.055, ARC_SPAN * 1.035, CARD_H * 1.06, 36, 2)
    const cards = new Map<number, LyricArcCard>()
    let fontStack = live.current.font
    let layoutSig = ''

    const makeGlassMaterial = () =>
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        transparent: true,
        depthWrite: false,
        uniforms: {
          uActive: { value: 0 },
          uOpacity: { value: 0 },
          uProgress: { value: 0 },
          uHover: { value: 0 },
          uDim: { value: live.current.settings.bgDim },
          uAcc: { value: new THREE.Color(live.current.accent) },
          uVib: { value: new THREE.Color(live.current.palette.vibrant) },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform float uActive, uOpacity, uProgress, uHover, uDim;
          uniform vec3 uAcc, uVib;
          varying vec2 vUv;
          void main() {
            if (uOpacity <= 0.01 || (uActive < 0.05 && uHover < 0.05)) discard;
            // Sleek frameless holographic smoked-glass blade (snug around typography, soft feathered horizontal wings)
            float xMask = smoothstep(0.02, 0.14, vUv.x) * (1.0 - smoothstep(0.86, 0.98, vUv.x));
            float yMask = smoothstep(0.11, 0.24, vUv.y) * (1.0 - smoothstep(0.76, 0.89, vUv.y));
            float fillMask = xMask * yMask;
            if (fillMask <= 0.004) discard;

            float baseAlpha = (uActive * (0.52 + uDim * 0.24) + uHover * 0.22) * fillMask;
            vec3 glassCol = mix(vec3(0.018, 0.024, 0.052), uVib * 0.08, 0.2);

            // Delicate holographic progress laser rail along the lower edge + subtle top hair-line
            float railSpan = smoothstep(0.10, 0.16, vUv.x) * (1.0 - smoothstep(0.84, 0.90, vUv.x));
            float railX = clamp((vUv.x - 0.12) / 0.76, 0.0, 1.0);
            float bottomLine = exp(-abs(vUv.y - 0.135) * 95.0) * railSpan;
            float topLine = exp(-abs(vUv.y - 0.865) * 110.0) * railSpan * 0.35;
            float progFill = 1.0 - smoothstep(uProgress - 0.01, uProgress + 0.012, railX);
            float progTip = exp(-abs(railX - uProgress) * 44.0) * step(0.005, uProgress) * step(uProgress, 0.995);

            vec3 spectralRail = mix(vec3(0.28, 0.94, 1.0), uAcc, railX);
            vec3 railCol = bottomLine * (
              spectralRail * (0.18 + progFill * 0.85) +
              vec3(1.0) * progTip * 1.5
            ) * uActive + spectralRail * topLine * (uActive * 0.45 + uHover * 0.75);

            // Precision corner ticks
            float cornerX = (exp(-abs(vUv.x - 0.11) * 140.0) + exp(-abs(vUv.x - 0.89) * 140.0)) * step(0.13, vUv.y) * step(vUv.y, 0.21);
            vec3 tickCol = mix(vec3(0.45, 0.96, 1.0), uAcc, 0.5) * cornerX * (uActive * 0.55 + uHover * 0.65);

            vec3 col = glassCol + railCol + tickCol;
            float outAlpha = clamp((baseAlpha + bottomLine * uActive * 0.62 + topLine * (uActive * 0.25 + uHover * 0.4) + cornerX * 0.4) * uOpacity, 0.0, 0.92);
            gl_FragColor = vec4(col, outAlpha);
          }
        `,
      })

    const layoutCard = (card: LyricArcCard) => {
      const { ctx, line } = card
      const { settings } = live.current
      const maxW = texW * 0.84
      const baseScale = texW / 1600
      let fontPx = Math.min(116 * baseScale, 96 * baseScale * settings.fontScale)
      const weight = Math.max(300, Math.min(900, 800 + (settings.weight ?? 0) * 100))

      const formatted = formatLyricTokens(line.words, settings.pangu)
      const badge = agentLabel(line.agent)
      let boxes: WordBox[] = []

      for (let attempt = 0; attempt < 18; attempt++) {
        ctx.font = `${weight} ${fontPx}px ${fontStack}`
        const badgeReserve = badge ? fontPx * 0.92 : 0
        const rows: { x: number; w: number; fullW: number; text: string; wordIndex: number }[][] = [[]]
        let x = badgeReserve

        formatted.forEach((rawText, idx) => {
          const fullW = ctx.measureText(rawText).width
          const trimmed = rawText.replace(/[\s\u2009]+$/u, '')
          const drawW = trimmed ? ctx.measureText(trimmed).width : fullW
          if (x + drawW > maxW && rows[rows.length - 1].length > 0) {
            rows.push([])
            x = 0
          }
          if (trimmed) {
            rows[rows.length - 1].push({ x, w: drawW, fullW, text: trimmed, wordIndex: idx })
          }
          x += fullW
        })

        const hasRoman = !!line.romanization && settings.showRoman
        const hasBg = !!line.background?.words.length
        const hasTr = !!line.translation && settings.showTranslation
        const lh = fontPx * 1.17
        const extraTop = hasRoman ? fontPx * 0.48 : 0
        const extraBot = (hasBg ? fontPx * 0.56 : 0) + (hasTr ? fontPx * 0.56 : 0)
        const totalH = extraTop + rows.length * lh + extraBot

        if (rows.length <= 2 && totalH <= texH * 0.82 && rows.every((r) => r.every((b) => b.w <= maxW))) {
          boxes = []
          let y0 = (texH - totalH) / 2 + extraTop + fontPx * 0.86
          rows.forEach((row, rIdx) => {
            const rRight = row.length ? row[row.length - 1].x + row[row.length - 1].w : 0
            const rLeft = rIdx === 0 ? 0 : row[0]?.x ?? 0
            const spanW = rRight - rLeft
            const offset = (texW - spanW) / 2 - rLeft
            for (const b of row) {
              boxes.push({
                x: b.x + offset,
                y: y0,
                w: b.w,
                text: b.text,
                wordIndex: b.wordIndex,
              })
            }
            y0 += lh
          })
          break
        }
        fontPx *= 0.86
      }

      // Optional backing-vocal boxes
      const bgBoxes: WordBox[] = []
      const bgFontPx = fontPx * 0.46
      if (line.background?.words.length) {
        ctx.font = `600 ${bgFontPx}px ${fontStack}`
        const bgTokens = formatLyricTokens(line.background.words, settings.pangu)
        let bx = 0
        const tmp: { x: number; w: number; text: string; wordIndex: number }[] = []
        bgTokens.forEach((raw, idx) => {
          const fullW = ctx.measureText(raw).width
          const trimmed = raw.replace(/[\s\u2009]+$/u, '')
          const drawW = trimmed ? ctx.measureText(trimmed).width : fullW
          if (trimmed) tmp.push({ x: bx, w: drawW, text: trimmed, wordIndex: idx })
          bx += fullW
        })
        const totalBgW = tmp.length ? tmp[tmp.length - 1].x + tmp[tmp.length - 1].w : 0
        const scaleDown = totalBgW > maxW ? maxW / totalBgW : 1
        const effBgPx = bgFontPx * scaleDown
        if (scaleDown < 1) {
          ctx.font = `600 ${effBgPx}px ${fontStack}`
          bx = 0
          tmp.length = 0
          bgTokens.forEach((raw, idx) => {
            const fullW = ctx.measureText(raw).width
            const trimmed = raw.replace(/[\s\u2009]+$/u, '')
            const drawW = trimmed ? ctx.measureText(trimmed).width : fullW
            if (trimmed) tmp.push({ x: bx, w: drawW, text: trimmed, wordIndex: idx })
            bx += fullW
          })
        }
        const finalW = tmp.length ? tmp[tmp.length - 1].x + tmp[tmp.length - 1].w : 0
        const off = (texW - finalW) / 2
        const lastMainY = boxes.length ? boxes[boxes.length - 1].y : texH * 0.52
        const bgY = lastMainY + fontPx * 0.54
        for (const item of tmp) {
          bgBoxes.push({ x: item.x + off, y: bgY, w: item.w, text: item.text, wordIndex: item.wordIndex })
        }
        card.bgFontPx = effBgPx
      } else {
        card.bgFontPx = bgFontPx
      }

      card.boxes = boxes
      card.bgBoxes = bgBoxes
      card.fontPx = fontPx
    }

    const drawCard = (card: LyricArcCard, timeSec: number, active: boolean) => {
      const { ctx, line, boxes, bgBoxes, fontPx, bgFontPx } = card
      const { settings, accent: curAccent } = live.current
      const sig = !active
        ? 'q'
        : line.wordTimed
          ? line.words.map((w) => Math.round(wordProgress(w, timeSec) * 60)).join(',') +
            (line.background ? '|' + line.background.words.map((w) => Math.round(wordProgress(w, timeSec) * 30)).join(',') : '')
          : `l:${Math.round(clamp01((timeSec - line.start) / Math.max(0.05, line.end - line.start)) * 80)}`
      if (sig === card.lastSig) return
      card.lastSig = sig

      const weight = Math.max(300, Math.min(900, 800 + (settings.weight ?? 0) * 100))
      ctx.clearRect(0, 0, texW, texH)
      ctx.textBaseline = 'alphabetic'
      ctx.textAlign = 'left'

      // 1. Romaji / phonetic line above main lyric (shown on active focal card for uncluttered 3D cues)
      if (active && line.romanization && settings.showRoman) {
        const firstY = boxes.length ? boxes[0].y : texH * 0.5
        ctx.font = `500 ${Math.max(13, fontPx * 0.34)}px ${fontStack}`
        ctx.fillStyle = 'rgba(188, 228, 255, 0.86)'
        ctx.textAlign = 'center'
        ctx.fillText(line.romanization, texW / 2, firstY - fontPx * 0.96, texW * 0.86)
        ctx.textAlign = 'left'
      }

      // 2. Duet / singer pill badge
      const badge = agentLabel(line.agent)
      if (badge && boxes.length) {
        const b0 = boxes[0]
        const pillH = fontPx * 0.44
        const pillW = fontPx * (badge.length > 1 ? 0.78 : 0.56)
        const px = b0.x - pillW - fontPx * 0.2
        const py = b0.y - fontPx * 0.62
        ctx.save()
        ctx.fillStyle = active ? curAccent : 'rgba(255,255,255,0.22)'
        ctx.beginPath()
        ctx.roundRect(px, py, pillW, pillH, pillH * 0.5)
        ctx.fill()
        ctx.font = `800 ${fontPx * 0.26}px ${fontStack}`
        ctx.fillStyle = active ? '#050710' : 'rgba(255,255,255,0.9)'
        ctx.textAlign = 'center'
        ctx.fillText(badge, px + pillW / 2, py + pillH * 0.72)
        ctx.restore()
      }

      // 3. Unsung base main glyphs
      ctx.font = `${weight} ${fontPx}px ${fontStack}`
      ctx.shadowBlur = 0
      ctx.fillStyle = active ? 'rgba(208, 224, 255, 0.42)' : 'rgba(232, 240, 255, 0.84)'
      for (const b of boxes) ctx.fillText(b.text, b.x, b.y)

      // 4. Sung chromatic-illuminated main glyphs
      if (active && boxes.length) {
        if (line.wordTimed) {
          for (const b of boxes) {
            const w = line.words[b.wordIndex]
            if (!w) continue
            const p = wordProgress(w, timeSec)
            if (p <= 0) continue
            ctx.save()
            ctx.beginPath()
            ctx.rect(b.x - 6, b.y - fontPx * 1.08, b.w * p + 6 + (p >= 1 ? 6 : 0), fontPx * 1.42)
            ctx.clip()
            ctx.shadowColor = curAccent
            ctx.shadowBlur = Math.round(fontPx * 0.22)
            ctx.fillStyle = '#ffffff'
            ctx.fillText(b.text, b.x, b.y)
            ctx.restore()

            // Prismatic RGB dispersion leading-edge flare inside the active character
            if (p > 0 && p < 1) {
              const edgeX = b.x + b.w * p
              const span = Math.max(10, fontPx * 0.28)
              ctx.save()
              ctx.beginPath()
              ctx.rect(edgeX - span, b.y - fontPx * 1.05, span * 1.65, fontPx * 1.38)
              ctx.clip()
              const lg = ctx.createLinearGradient(edgeX - span, 0, edgeX + span * 0.65, 0)
              lg.addColorStop(0, 'rgba(255,255,255,0)')
              lg.addColorStop(0.45, '#ff58a6')
              lg.addColorStop(0.72, '#ffffff')
              lg.addColorStop(1, '#3cf4ff')
              ctx.fillStyle = lg
              ctx.fillText(b.text, b.x, b.y)
              ctx.restore()
            }
          }
        } else {
          // Line-timed smooth horizontal illumination
          const lp = clamp01((timeSec - line.start) / Math.max(0.05, line.end - line.start))
          const totalW = boxes.reduce((acc, b) => acc + Math.max(1, b.w), 0)
          let rem = lp * totalW
          ctx.save()
          ctx.shadowColor = curAccent
          ctx.shadowBlur = Math.round(fontPx * 0.2)
          ctx.fillStyle = '#ffffff'
          for (const b of boxes) {
            if (rem <= 0) break
            const frac = clamp01(rem / Math.max(1, b.w))
            ctx.save()
            ctx.beginPath()
            ctx.rect(b.x - 6, b.y - fontPx * 1.08, b.w * frac + (frac >= 1 ? 12 : 6), fontPx * 1.42)
            ctx.clip()
            ctx.fillText(b.text, b.x, b.y)
            ctx.restore()
            rem -= Math.max(1, b.w)
          }
          ctx.restore()
        }
      }

      // 5. Backing vocals (shown on active focal card)
      if (active && bgBoxes.length && line.background) {
        ctx.font = `600 ${bgFontPx}px ${fontStack}`
        ctx.fillStyle = 'rgba(195, 214, 248, 0.45)'
        for (const b of bgBoxes) ctx.fillText(b.text, b.x, b.y)
        ctx.fillStyle = 'rgba(240, 248, 255, 0.92)'
        for (const b of bgBoxes) {
          const w = line.background.words[b.wordIndex]
          const p = w ? wordProgress(w, timeSec) : 0
          if (p <= 0) continue
          ctx.save()
          ctx.beginPath()
          ctx.rect(b.x - 3, b.y - bgFontPx * 1.08, b.w * p + 6, bgFontPx * 1.4)
          ctx.clip()
          ctx.fillText(b.text, b.x, b.y)
          ctx.restore()
        }
      }

      // 6. Translation (shown on active focal card so queued 3D neighbor arcs stay airy & overlap-free)
      if (active && line.translation && settings.showTranslation) {
        const anchorY = bgBoxes.length
          ? bgBoxes[bgBoxes.length - 1].y + fontPx * 0.52
          : (boxes.length ? boxes[boxes.length - 1].y : texH * 0.52) + fontPx * 0.62
        ctx.font = `600 ${Math.max(15, fontPx * 0.43)}px ${live.current.trFont}`
        ctx.fillStyle = 'rgba(235, 244, 255, 0.9)'
        ctx.textAlign = 'center'
        withLang(ctx, live.current.trLang, () => ctx.fillText(line.translation!, texW / 2, anchorY, texW * 0.88))
        ctx.textAlign = 'left'
      }

      card.tex.needsUpdate = true
    }

    const createCard = (i: number, line: LyricLine): LyricArcCard => {
      const canvas = document.createElement('canvas')
      canvas.width = texW
      canvas.height = texH
      const ctx = canvas.getContext('2d')!
      const tex = new THREE.CanvasTexture(canvas)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.anisotropy = maxAniso
      tex.minFilter = THREE.LinearMipmapLinearFilter
      tex.magFilter = THREE.LinearFilter

      const glassMat = makeGlassMaterial()
      const glassMesh = new THREE.Mesh(glassRibbonGeo, glassMat)
      glassMesh.renderOrder = 4

      const textMat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
      const textMesh = new THREE.Mesh(textRibbonGeo, textMat)
      textMesh.renderOrder = 5
      textMesh.userData.cardIndex = i

      const group = new THREE.Group()
      group.add(glassMesh, textMesh)
      scene.add(group)

      const card: LyricArcCard = {
        index: i,
        line,
        group,
        glassMesh,
        glassMat,
        textMesh,
        textMat,
        tex,
        canvas,
        ctx,
        boxes: [],
        bgBoxes: [],
        fontPx: 84,
        bgFontPx: 38,
        lastSig: '',
      }
      layoutCard(card)
      return card
    }

    const disposeCard = (i: number) => {
      const c = cards.get(i)
      if (!c) return
      scene.remove(c.group)
      c.tex.dispose()
      c.textMat.dispose()
      c.glassMat.dispose()
      cards.delete(i)
    }

    /* ==================== 8. Interactive 3D Orbit, Parallax, Zoom & Raycast Seek ==================== */
    const orbit = {
      az: 0,
      el: 0,
      targetAz: 0,
      targetEl: 0,
      zoom: 1,
      targetZoom: 1,
      dragging: false,
      downX: 0,
      downY: 0,
      startAz: 0,
      startEl: 0,
      movedPx: 0,
      pointerNdc: new THREE.Vector2(0, 0),
      pointerInside: false,
      hoveredCard: -1,
      lastRayAt: 0,
    }
    let lastOrbitedState = false

    const updateOrbitedFlag = () => {
      const moved =
        Math.abs(orbit.targetAz) > 0.045 || Math.abs(orbit.targetEl) > 0.045 || Math.abs(orbit.targetZoom - 1) > 0.045
      if (moved !== lastOrbitedState) {
        lastOrbitedState = moved
        setOrbited(moved)
      }
    }

    const resetOrbit = () => {
      orbit.targetAz = 0
      orbit.targetEl = 0
      orbit.targetZoom = 1
      updateOrbitedFlag()
    }
    resetOrbitRef.current = resetOrbit

    const raycaster = new THREE.Raycaster()
    const pickLyricCard = (clientX: number, clientY: number): number => {
      const r = renderer.domElement.getBoundingClientRect()
      if (!r.width || !r.height) return -1
      const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1)
      raycaster.setFromCamera(ndc, camera)
      const targets: THREE.Object3D[] = []
      for (const c of cards.values()) {
        if (c.group.visible && c.textMat.opacity > 0.08) targets.push(c.textMesh)
      }
      const hits = raycaster.intersectObjects(targets, false)
      for (const h of hits) {
        // Ignore transparent outer ribbon padding so foreground margins never block neighbor 3D arcs
        if (h.uv && (h.uv.y < 0.22 || h.uv.y > 0.80 || h.uv.x < 0.08 || h.uv.x > 0.92)) continue
        return h.object.userData.cardIndex as number
      }
      return -1
    }

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return
      orbit.dragging = true
      orbit.downX = e.clientX
      orbit.downY = e.clientY
      orbit.startAz = orbit.targetAz
      orbit.startEl = orbit.targetEl
      orbit.movedPx = 0
      el.classList.add('dragging')
      renderer.domElement.setPointerCapture(e.pointerId)
    }

    const onPointerMove = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect()
      if (!r.width || !r.height) return
      orbit.pointerInside = true
      orbit.pointerNdc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)

      if (orbit.dragging) {
        const dx = e.clientX - orbit.downX
        const dy = e.clientY - orbit.downY
        orbit.movedPx = Math.max(orbit.movedPx, Math.hypot(dx, dy))
        if (orbit.movedPx > 4) {
          orbit.targetAz = THREE.MathUtils.clamp(orbit.startAz - (dx / r.width) * 1.65, -0.92, 0.92)
          orbit.targetEl = THREE.MathUtils.clamp(orbit.startEl + (dy / r.height) * 0.95, -0.06, 0.54)
          updateOrbitedFlag()
        }
        return
      }

      const now = performance.now()
      if (now - orbit.lastRayAt > 42) {
        orbit.lastRayAt = now
        const hit = pickLyricCard(e.clientX, e.clientY)
        if (hit !== orbit.hoveredCard) {
          orbit.hoveredCard = hit
          el.classList.toggle('hover-card', hit >= 0)
        }
      }
    }

    const onPointerUp = (e: PointerEvent) => {
      if (!orbit.dragging) return
      orbit.dragging = false
      el.classList.remove('dragging')
      if (renderer.domElement.hasPointerCapture(e.pointerId)) {
        renderer.domElement.releasePointerCapture(e.pointerId)
      }
      if (orbit.movedPx < 6) {
        const hit = pickLyricCard(e.clientX, e.clientY)
        const line = hit >= 0 ? live.current.lyrics?.lines[hit] : undefined
        if (line) seekToLine(line)
      }
    }

    const onPointerLeave = () => {
      orbit.pointerInside = false
      if (!orbit.dragging && orbit.hoveredCard !== -1) {
        orbit.hoveredCard = -1
        el.classList.remove('hover-card')
      }
    }

    const onWheel = (e: WheelEvent) => {
      e.preventDefault()
      orbit.targetZoom = THREE.MathUtils.clamp(orbit.targetZoom + Math.sign(e.deltaY) * 0.06, 0.74, 1.34)
      updateOrbitedFlag()
    }

    const onDblClick = () => resetOrbit()

    const onContextLost = (e: Event) => {
      e.preventDefault()
      setWebglFailed(true)
    }

    const dom = renderer.domElement
    dom.addEventListener('pointerdown', onPointerDown)
    dom.addEventListener('pointermove', onPointerMove)
    dom.addEventListener('pointerup', onPointerUp)
    dom.addEventListener('pointercancel', onPointerUp)
    dom.addEventListener('pointerleave', onPointerLeave)
    dom.addEventListener('wheel', onWheel, { passive: false })
    dom.addEventListener('dblclick', onDblClick)
    dom.addEventListener('webglcontextlost', onContextLost)

    const resize = () => {
      const w = el.clientWidth
      const h = el.clientHeight
      if (!w || !h) return
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.fov = w < h ? 58 : 48
      camera.updateProjectionMatrix()
      mirrorCam.aspect = camera.aspect
      mirrorCam.fov = camera.fov
      mirrorCam.updateProjectionMatrix()
      if (mirrorRT) {
        const mw = Math.max(2, Math.round(w * mirrorScale))
        const mh = Math.max(2, Math.round(h * mirrorScale))
        if (mirrorRT.width !== mw || mirrorRT.height !== mh) mirrorRT.setSize(mw, mh)
      }
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(el)

    const refreshTypography = () => {
      for (const c of cards.values()) {
        layoutCard(c)
        c.lastSig = ''
      }
    }
    document.fonts.addEventListener('loadingdone', refreshTypography)

    coverHandlerRef.current = (tex: THREE.Texture | null) => {
      activeCoverTex = tex ?? dummyCover
      hasCover = tex ? 1 : 0
      skyMat.uniforms.uCover.value = activeCoverTex
      skyMat.uniforms.uHasCover.value = hasCover
      coreMat.uniforms.uCover.value = activeCoverTex
      coreMat.uniforms.uHasCover.value = hasCover
    }

    /* ==================== 9. Main 60/120fps Choreographed Frame Loop ==================== */
    let focus = -1
    let simClock = 0
    let spectrumVis = settings.showSpectrum ? 1 : 0
    const lookTarget = new THREE.Vector3(0, -0.05, 0)
    const parallaxSmooth = new THREE.Vector2(0, 0)
    const beamOrigin = new THREE.Vector3()
    const beamTarget = new THREE.Vector3(0, -0.35, 3.2)
    const desiredTarget = new THREE.Vector3(0, -0.35, 3.2)
    const localApex = new THREE.Vector3(0, -1.32, 0)
    const localLead = new THREE.Vector3()
    const segPt = new THREE.Vector3()
    const segDir = new THREE.Vector3()
    const viewDir = new THREE.Vector3()
    const sideVec = new THREE.Vector3()
    let beamPower = 0
    let sparkCarry = 0

    const unsub = engine.subscribe((f) => {
      const { lyrics: curLyrics, palette: pal, accent: acc, settings: st, font: curFont } = live.current
      const lines = curLyrics?.lines ?? []
      const lState = computeState(curLyrics, f.t)
      const I = st.intensity
      const playing = !engine.audio.paused

      simClock += f.dt * (0.35 + I * 0.65)
      const animT = I > 0 ? simClock : 0

      // Sync typography & color changes immediately
      const sigNow = `${curFont}|${live.current.trFont}|${st.showTranslation}|${st.showRoman}|${st.pangu}|${st.weight}|${st.fontScale}|${acc}`
      if (sigNow !== layoutSig) {
        layoutSig = sigNow
        fontStack = curFont
        refreshTypography()
      }

      // Update live color uniforms smoothly
      skyMat.uniforms.uDark.value.set(pal.dark)
      skyMat.uniforms.uDom.value.set(pal.dominant)
      skyMat.uniforms.uVib.value.set(pal.vibrant)
      skyMat.uniforms.uAcc.value.set(acc)
      skyMat.uniforms.uDim.value = st.bgDim
      skyMat.uniforms.uMode.value = st.bgMode === 'solid' ? 2 : st.bgMode === 'cover' ? 1 : 0
      skyMat.uniforms.uTime.value = animT
      skyMat.uniforms.uEnergy.value = engine.energy * I
      skyMat.uniforms.uBeat.value = engine.beat * I

      coreMat.uniforms.uTime.value = animT
      coreMat.uniforms.uBeat.value = engine.beat * I
      coreMat.uniforms.uVib.value.set(pal.vibrant)
      coreMat.uniforms.uAcc.value.set(acc)

      for (const cm of [crystalBackMat, crystalFrontMat]) {
        cm.uniforms.uTime.value = animT
        cm.uniforms.uBeat.value = engine.beat * I
        cm.uniforms.uEnergy.value = engine.energy * I
        cm.uniforms.uDark.value.set(pal.dark)
        cm.uniforms.uDom.value.set(pal.dominant)
        cm.uniforms.uVib.value.set(pal.vibrant)
        cm.uniforms.uAcc.value.set(acc)
      }

      crystalHaloMat.color.set(acc)
      crystalHaloMat.opacity = 0.34 + engine.energy * 0.24 * I + engine.beat * 0.2 * I
      crystalHalo.scale.setScalar(4.5 + engine.beat * 0.7 * I)

      // Crystal levitation + gyroscopic gimbal precession
      crystalRig.position.y = CRYSTAL_BASE.y + Math.sin(animT * 1.4) * 0.1 * Math.min(1.2, I)
      crystalGroup.rotation.y = animT * (0.48 + engine.energy * 0.55)
      crystalGroup.rotation.x = Math.sin(animT * 0.72) * 0.12 * Math.min(1, I)
      crystalGroup.rotation.z = Math.cos(animT * 0.54) * 0.08 * Math.min(1, I)

      gimbalGroups.forEach((grp, idx) => {
        const gm = gimbalMats[idx]
        gm.uniforms.uTime.value = animT
        gm.uniforms.uBeat.value = engine.beat * I
        gm.uniforms.uAcc.value.set(acc)
        gm.uniforms.uVib.value.set(pal.vibrant)
        if (idx === 0) {
          grp.rotation.x = 0.65 + animT * (0.55 + engine.bass * 0.8)
          grp.rotation.y = animT * 0.34
        } else if (idx === 1) {
          grp.rotation.y = 0.9 - animT * (0.46 + engine.mid * 0.7)
          grp.rotation.z = 0.45 + Math.sin(animT * 0.6) * 0.45
        } else {
          grp.rotation.z = -0.5 + animT * (0.38 + engine.treble * 0.9)
          grp.rotation.x = 1.15 + Math.cos(animT * 0.48) * 0.35
        }
      })
      dialMat.uniforms.uTime.value = animT
      dialMat.uniforms.uAcc.value.set(acc)
      dialMat.uniforms.uEnergy.value = engine.energy * I

      // 3D Instanced Acoustic Amphitheater update
      const targetSpecVis = st.showSpectrum ? 1 : 0
      spectrumVis += (targetSpecVis - spectrumVis) * (1 - Math.exp(-f.dt * 8))
      pillarMat.uniforms.uDark.value.set(pal.dark)
      pillarMat.uniforms.uDom.value.set(pal.dominant)
      pillarMat.uniforms.uVib.value.set(pal.vibrant)
      pillarMat.uniforms.uAcc.value.set(acc)
      pillarMat.uniforms.uBeat.value = engine.beat * I
      pillarMat.uniforms.uOpacity.value = spectrumVis
      capMat.color.set(acc)
      capMat.opacity = 0.88 * spectrumVis
      pillarsMesh.visible = spectrumVis > 0.015
      capsMesh.visible = spectrumVis > 0.015

      if (pillarsMesh.visible) {
        const bins = engine.freq
        const maxBin = Math.floor(bins.length * 0.56)
        for (let i = 0; i < pillarCount; i++) {
          const meta = pillarBasePos[i]
          const binIdx = Math.min(maxBin - 1, Math.floor((meta.freqNorm ** 1.45) * maxBin))
          const raw = I > 0 ? (bins[binIdx] / 255) * Math.min(1.45, 0.75 + I * 0.4) : 0.16
          const idleBreath = 0.08 + 0.04 * Math.sin(animT * 1.9 + i * 0.28)
          const goal = Math.max(idleBreath, raw)
          const atk = goal > pillarSmooth[i] ? 18 : 6.5
          pillarSmooth[i] += (goal - pillarSmooth[i]) * (1 - Math.exp(-f.dt * atk))
          pillarLevels[i] = clamp01(pillarSmooth[i])

          const h = Math.max(0.08, (0.14 + pillarSmooth[i] * 2.85 * meta.rearScale) * spectrumVis)
          dummyObj.position.set(meta.x, FLOOR_Y, meta.z)
          dummyObj.rotation.set(0, meta.rotY, 0)
          dummyObj.scale.set(1, h, 1)
          dummyObj.updateMatrix()
          pillarsMesh.setMatrixAt(i, dummyObj.matrix)

          if (h > peakHeights[i]) {
            peakHeights[i] = h + 0.08
            peakVels[i] = 0.35 + engine.beat * 0.4
          } else {
            peakVels[i] -= f.dt * 2.4
            peakHeights[i] = Math.max(h + 0.05, peakHeights[i] + peakVels[i] * f.dt)
          }
          dummyObj.position.set(meta.x, FLOOR_Y + peakHeights[i], meta.z)
          dummyObj.scale.set(1, 1, 1)
          dummyObj.updateMatrix()
          capsMesh.setMatrixAt(i, dummyObj.matrix)
        }
        aLevelAttr.needsUpdate = true
        pillarsMesh.instanceMatrix.needsUpdate = true
        capsMesh.instanceMatrix.needsUpdate = true
      }

      // Camera Orbit + Responsive Portrait Framing
      const damp = 1 - Math.exp(-f.dt * 10)
      orbit.az += (orbit.targetAz - orbit.az) * damp
      orbit.el += (orbit.targetEl - orbit.el) * damp
      orbit.zoom += (orbit.targetZoom - orbit.zoom) * damp

      const pxGoalX = orbit.pointerInside && !orbit.dragging ? orbit.pointerNdc.x * 0.06 * Math.min(1, I) : 0
      const pxGoalY = orbit.pointerInside && !orbit.dragging ? orbit.pointerNdc.y * 0.04 * Math.min(1, I) : 0
      parallaxSmooth.x += (pxGoalX - parallaxSmooth.x) * (1 - Math.exp(-f.dt * 4))
      parallaxSmooth.y += (pxGoalY - parallaxSmooth.y) * (1 - Math.exp(-f.dt * 4))

      const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
      // Automatically step back on portrait screens so the full 3D arc & crystal stay framed
      const minHorizontalDist = 5.4 / Math.max(0.28, camera.aspect * halfH)
      const baseDist = Math.max(11.1, minHorizontalDist) * orbit.zoom
      const idleAz = Math.sin(animT * 0.28) * 0.035 * Math.min(1, I)
      const totalAz = orbit.az + parallaxSmooth.x + idleAz
      const totalEl = THREE.MathUtils.clamp(0.085 + orbit.el + parallaxSmooth.y, 0.02, 0.66)

      const pivotZ = 0.45
      const horizR = baseDist * Math.cos(totalEl)
      camera.position.set(
        Math.sin(totalAz) * horizR,
        Math.max(FLOOR_Y + 0.42, -0.1 + Math.sin(totalEl) * baseDist),
        pivotZ + Math.cos(totalAz) * horizR - engine.beat * 0.14 * Math.min(1, I),
      )
      lookTarget.set(0, -0.08 - Math.max(0, (1 - camera.aspect) * 0.22), -0.35)
      camera.lookAt(lookTarget)
      camera.updateMatrixWorld()

      // Curved 3D Lyric Carousel management & choreography
      let targetFocus = Math.max(0, lState.index)
      if (I > 0 && lState.index >= 0 && lState.gap && lines[lState.index + 1]) {
        const a = lines[lState.index].end
        const b = lines[lState.index + 1].start
        const k = clamp01((f.t - a) / Math.max(0.28, b - a))
        targetFocus = lState.index + k * k * (3 - 2 * k)
      }
      const jump = focus < 0 || Math.abs(targetFocus - focus) > 1.5 || I === 0
      if (jump) focus = targetFocus
      else focus += (targetFocus - focus) * (1 - Math.exp(-f.dt * 7.5))

      const lo = lines.length ? Math.max(0, Math.floor(focus) - 1) : 0
      const hi = lines.length ? Math.min(lines.length - 1, Math.floor(focus) + 2) : -1
      for (const k of [...cards.keys()]) {
        if (k < lo || k > hi || cards.get(k)!.line !== lines[k]) disposeCard(k)
      }
      for (let i = lo; i <= hi; i++) {
        if (!cards.has(i)) cards.set(i, createCard(i, lines[i]))
      }

      let activeLeadLocked = false
      for (const [i, c] of cards) {
        const d = i - focus
        const isCurrent = i === lState.index && !lState.gap
        const isCueHead = lState.index < 0 && i === 0
        const active = isCurrent || isCueHead

        const fade = d < 0 ? Math.max(0, 1 + d * 1.42) * 0.36 : Math.max(0, 1 - d / 2.35) ** 1.85
        const opacity = active ? Math.max(0.96, fade) : fade * 0.62
        c.group.visible = opacity > 0.02
        if (!c.group.visible) continue

        const scale = active ? 1 + engine.beat * 0.016 * Math.min(1, I) : Math.max(0.76, 0.88 - Math.max(0, d) * 0.07)
        const minSafeY = FLOOR_Y + CARD_H * 0.48 * scale
        const rawY =
          d >= 0
            ? -0.22 - d * 1.18 + Math.sin(animT * 1.6 + i) * 0.025 * Math.min(1, I)
            : -0.22 - d * 0.96
        const y = Math.max(minSafeY, rawY)
        const z = d >= 0 ? 3.2 - d * 1.25 : 3.2 + d * 1.55
        const rotX = d >= 0 ? -0.02 - d * 0.06 : 0.08

        c.group.position.set(0, y, z)
        c.group.rotation.set(rotX, 0, 0)
        c.group.scale.setScalar(scale)
        c.group.updateMatrixWorld()

        c.textMat.opacity = opacity
        drawCard(c, f.t, active)

        const lead = computeLeadUV(
          c.boxes,
          c.line.words,
          f.t,
          c.line.start,
          c.line.end,
          !!c.line.wordTimed,
          texW,
          texH,
          c.fontPx,
        )

        c.glassMat.uniforms.uActive.value = active ? 1 : 0
        c.glassMat.uniforms.uOpacity.value = opacity
        c.glassMat.uniforms.uProgress.value = isCurrent ? lead.lineProg : 0
        c.glassMat.uniforms.uHover.value = orbit.hoveredCard === i ? 1 : 0
        c.glassMat.uniforms.uDim.value = st.bgDim
        c.glassMat.uniforms.uAcc.value.set(acc)
        c.glassMat.uniforms.uVib.value.set(pal.vibrant)

        if (isCurrent && lead.locked) {
          const sample = arcPointOnRibbon(lead.u, lead.v, ARC_RADIUS, ARC_SPAN, CARD_H)
          localLead.set(sample.x, sample.y, sample.z + 0.04)
          desiredTarget.copy(localLead).applyMatrix4(c.group.matrixWorld)
          activeLeadLocked = true
        }
      }

      // 3D Volumetric Prism Laser Beam + Contact Starburst
      crystalFrontMesh.updateMatrixWorld()
      beamOrigin.copy(localApex).applyMatrix4(crystalFrontMesh.matrixWorld)

      if (!activeLeadLocked) {
        // Gentle idle/interlude optical sweep across the stage focal arc
        desiredTarget.set(
          Math.sin(animT * 1.15) * 2.2,
          -0.42 + Math.cos(animT * 1.7) * 0.18,
          2.85 + Math.cos(animT * 1.15) * 0.35,
        )
      }
      const trackRate = activeLeadLocked ? 22 : 5
      beamTarget.lerp(desiredTarget, jump ? 1 : 1 - Math.exp(-f.dt * trackRate))

      const targetPower = lines.length
        ? activeLeadLocked
          ? 0.92 + engine.beat * 0.25 * I
          : I > 0
            ? 0.22 + engine.energy * 0.22
            : 0
        : I > 0
          ? 0.3 + engine.energy * 0.35
          : 0
      beamPower += (targetPower - beamPower) * (1 - Math.exp(-f.dt * 10))
      beamMat.uniforms.uTime.value = animT
      beamMat.uniforms.uAcc.value.set(acc)
      beamMat.uniforms.uVib.value.set(pal.vibrant)
      beamMat.uniforms.uPower.value = beamPower
      beamMat.uniforms.uBeat.value = engine.beat * I
      beamMesh.visible = beamPower > 0.015

      if (beamMesh.visible) {
        segDir.subVectors(beamTarget, beamOrigin).normalize()
        for (let i = 0; i <= BEAM_SEGS; i++) {
          const s = i / BEAM_SEGS
          segPt.lerpVectors(beamOrigin, beamTarget, s)
          // Subtle harmonic standing-wave shimmer in the middle of the laser beam
          const env = Math.sin(s * Math.PI)
          const vib = Math.sin(s * 14 - animT * 18) * 0.025 * engine.treble * I * env
          viewDir.subVectors(camera.position, segPt).normalize()
          sideVec.crossVectors(segDir, viewDir).normalize()
          const halfW = (0.085 + s * 0.055 + engine.beat * 0.04 * I) * (0.75 + 0.25 * env)
          const ox = sideVec.x * vib
          const oy = sideVec.y * vib
          const oz = sideVec.z * vib

          const bIdx = i * 6
          beamPos[bIdx] = segPt.x + ox - sideVec.x * halfW
          beamPos[bIdx + 1] = segPt.y + oy - sideVec.y * halfW
          beamPos[bIdx + 2] = segPt.z + oz - sideVec.z * halfW
          beamPos[bIdx + 3] = segPt.x + ox + sideVec.x * halfW
          beamPos[bIdx + 4] = segPt.y + oy + sideVec.y * halfW
          beamPos[bIdx + 5] = segPt.z + oz + sideVec.z * halfW
        }
        beamPosAttr.needsUpdate = true
      }

      contactFlare.visible = beamPower > 0.05
      if (contactFlare.visible) {
        contactFlare.position.copy(beamTarget)
        const flareScale = activeLeadLocked ? 0.82 + engine.beat * 0.42 * I : 0.45
        contactFlare.scale.set(flareScale * 1.45, flareScale * 0.85, 1)
        flareMat.opacity = Math.min(1, beamPower * (activeLeadLocked ? 0.92 : 0.38))
        flareMat.color.set(activeLeadLocked ? '#ffffff' : acc)
      }

      // Emit & integrate 3D GPU sparks
      pMat.uniforms.uAcc.value.set(acc)
      pMat.uniforms.uVib.value.set(pal.vibrant)
      if (I > 0) {
        const rate = (activeLeadLocked && playing ? 48 + engine.energy * 55 : 10 + engine.energy * 16) * Math.min(1.4, I)
        sparkCarry += f.dt * rate
        while (sparkCarry >= 1) {
          sparkCarry -= 1
          if (activeLeadLocked && playing) {
            const a = Math.random() * Math.PI * 2
            const spd = 0.45 + Math.random() * 1.35 + engine.beat * 0.9
            spawnSpark(
              beamTarget.x + (Math.random() - 0.5) * 0.12,
              beamTarget.y + (Math.random() - 0.5) * 0.1,
              beamTarget.z + 0.05,
              Math.cos(a) * spd * 0.65,
              0.55 + Math.abs(Math.sin(a)) * spd * 0.85,
              0.25 + Math.random() * 0.65,
              0.65 + Math.random() * 0.75,
            )
          } else {
            // Ambient prismatic motes rising inside the 3D amphitheater
            const a = Math.random() * Math.PI * 2
            const r = 1.8 + Math.random() * 6.4
            spawnSpark(
              Math.cos(a) * r,
              FLOOR_Y + 0.15 + Math.random() * 2.8,
              -1.4 + Math.sin(a) * r,
              (Math.random() - 0.5) * 0.25,
              0.28 + Math.random() * 0.45,
              (Math.random() - 0.5) * 0.25,
              1.6 + Math.random() * 1.6,
            )
          }
        }

        for (let i = 0; i < particleCount; i++) {
          if (pLife[i] <= 0) continue
          pLife[i] = Math.max(0, pLife[i] - f.dt / pMaxLife[i])
          const i3 = i * 3
          // Gentle curl swirl + thermal buoyancy
          pVel[i3] += Math.sin(animT * 2.5 + pSeed[i] * 12) * f.dt * 0.45
          pVel[i3 + 1] += f.dt * 0.32
          pPos[i3] += pVel[i3] * f.dt
          pPos[i3 + 1] = Math.max(FLOOR_Y + 0.05, pPos[i3 + 1] + pVel[i3 + 1] * f.dt)
          pPos[i3 + 2] += pVel[i3 + 2] * f.dt
        }
        pPosAttr.needsUpdate = true
        pLifeAttr.needsUpdate = true
      }

      // Floor uniforms & Real-Time Planar Mirror Reflection Pass
      floorMat.uniforms.uTime.value = animT
      floorMat.uniforms.uBass.value = engine.bass * I
      floorMat.uniforms.uBeat.value = engine.beat * I
      floorMat.uniforms.uEnergy.value = engine.energy * I
      floorMat.uniforms.uDim.value = st.bgDim
      floorMat.uniforms.uDark.value.set(pal.dark)
      floorMat.uniforms.uDom.value.set(pal.dominant)
      floorMat.uniforms.uVib.value.set(pal.vibrant)
      floorMat.uniforms.uAcc.value.set(acc)

      if (mirrorRT) {
        const mirrored = computeMirroredCameraPose(camera.position, lookTarget, FLOOR_Y)
        mirrorCam.position.copy(mirrored.pos)
        mirrorCam.up.set(0, 1, 0)
        mirrorCam.lookAt(mirrored.look)
        mirrorCam.updateMatrixWorld()
        ;(floorMat.uniforms.uMirrorMat.value as THREE.Matrix4).multiplyMatrices(
          mirrorCam.projectionMatrix,
          mirrorCam.matrixWorldInverse,
        )

        floorMesh.visible = false
        skyMesh.visible = false
        renderer.setRenderTarget(mirrorRT)
        renderer.clear()
        renderer.render(scene, mirrorCam)
        renderer.setRenderTarget(null)
        floorMesh.visible = true
        skyMesh.visible = true
      }

      renderer.render(scene, camera)
    })

    return () => {
      unsub()
      coverHandlerRef.current = null
      resetOrbitRef.current = null
      document.fonts.removeEventListener('loadingdone', refreshTypography)
      ro.disconnect()
      dom.removeEventListener('pointerdown', onPointerDown)
      dom.removeEventListener('pointermove', onPointerMove)
      dom.removeEventListener('pointerup', onPointerUp)
      dom.removeEventListener('pointercancel', onPointerUp)
      dom.removeEventListener('pointerleave', onPointerLeave)
      dom.removeEventListener('wheel', onWheel)
      dom.removeEventListener('dblclick', onDblClick)
      dom.removeEventListener('webglcontextlost', onContextLost)

      for (const k of [...cards.keys()]) disposeCard(k)
      textRibbonGeo.dispose()
      glassRibbonGeo.dispose()
      skyGeo.dispose()
      skyMat.dispose()
      haloTex.dispose()
      crystalHaloMat.dispose()
      coreGeo.dispose()
      coreMat.dispose()
      crystalGeo.dispose()
      crystalBackMat.dispose()
      crystalFrontMat.dispose()
      gimbalGeos.forEach((g) => g.dispose())
      gimbalMats.forEach((m) => m.dispose())
      extraDisposables.forEach((d) => d.dispose())
      dialGeo.dispose()
      dialMat.dispose()
      pillarGeo.dispose()
      pillarMat.dispose()
      capGeo.dispose()
      capMat.dispose()
      beamGeo.dispose()
      beamMat.dispose()
      flareMat.dispose()
      pGeo.dispose()
      pMat.dispose()
      floorGeo.dispose()
      floorMat.dispose()
      mirrorRT?.dispose()
      dummyCover.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      dom.remove()
    }
  }, [settings.perf])

  // Load album cover artwork into the crystal plasma core & sky aurora when track changes
  useEffect(() => {
    const src = track.cover
    if (!src) {
      coverHandlerRef.current?.(null)
      return
    }
    let cancelled = false
    let loadedTex: THREE.Texture | null = null
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (cancelled) return
      const tex = new THREE.Texture(img)
      tex.colorSpace = THREE.SRGBColorSpace
      tex.needsUpdate = true
      loadedTex = tex
      coverHandlerRef.current?.(tex)
    }
    img.onerror = () => {
      if (!cancelled) coverHandlerRef.current?.(null)
    }
    img.src = src
    return () => {
      cancelled = true
      coverHandlerRef.current?.(null)
      loadedTex?.dispose()
    }
  }, [track.cover])

  const fbLine = lyrics?.lines[Math.max(0, fallbackState.index)]

  return (
    <div className="st-prism" style={{ '--acc': accent } as CSSProperties}>
      {!webglFailed ? (
        <>
          <div className="pr-mount" ref={mount} />
          <div className="pr-vignette" />
        </>
      ) : (
        <div className="pr-fallback">
          <div className="pr-fb-gem" aria-hidden />
          {fbLine && (
            <>
              <button className="pr-fb-line" onClick={() => seekToLine(fbLine)}>
                {fbLine.text}
              </button>
              {settings.showRoman && fbLine.romanization && <div className="pr-fb-sub">{fbLine.romanization}</div>}
              {settings.showTranslation && fbLine.translation && <Tr className="pr-fb-sub">{fbLine.translation}</Tr>}
            </>
          )}
        </div>
      )}

      <div className="pr-meta">
        <div className="pr-kicker">
          <i /> PRISM 3D
        </div>
        <div className="pr-t">{track.title}</div>
        {track.altTitle && <div className="alt-title">{track.altTitle}</div>}
        <div className="pr-a">{track.artist}</div>
      </div>

      <div className="pr-hud-right">
        {orbited && (
          <button className="pr-reset" onClick={() => resetOrbitRef.current?.()}>
            {t('lyrics.lumina.prism.resetView')}
          </button>
        )}
        <div className="pr-hint">{t('lyrics.lumina.prism.hint')}</div>
      </div>

      {!lyrics?.lines.length && <NoLyrics track={track} />}
    </div>
  )
}
