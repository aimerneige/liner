import * as THREE from 'three'
import type { Settings } from '../../core/store'
import {
  bStageDeck,
  beam,
  domeCrowdAtlas,
  flare,
  glow,
  lineArray,
  randomSequence,
  stands,
  surface,
  truss,
  videoWall,
} from './textures'
import {
  AUDIENCE_ASPECT,
  audience,
  backline,
  clubBrick,
  curtains,
  drums,
  microphone,
  spotlight,
  stageFloor,
} from './club'

export type Venue = 'live' | 'livehouse'
/** Beat-locked clock: `phase` in beats (whole numbers on the beat), `lock` 0..1 how sure. */
export interface Rhythm {
  phase: number
  lock: number
}
type Motion = (time: number, beat: number, bass: number, rhythm: Rhythm) => void

// Kept to a whole number of two-beat cycles so wrapping is seamless and the
// shaders stay precise through long songs.
const GROOVE_WRAP = 8

interface PenlightSeed {
  x: number
  y: number
  z: number
  phase: number
  scale: number
  colorIdx: number
  jitter: number
}

// Stage centre is near the origin. +Z runs along the thrust towards the audience and camera.
export function createConcert(canvas: HTMLCanvasElement, venue: Venue, perf: Settings['perf']) {
  const context = canvas.getContext('webgl2', { alpha: false, antialias: perf === 'high' })
  if (!context) return
  const renderer = new THREE.WebGLRenderer({ canvas, context })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(45, 1, 0.15, 150)
  const room = new THREE.Group()
  scene.add(room)
  const club = venue === 'livehouse'
  scene.background = new THREE.Color(club ? '#10060a' : '#05071b')
  scene.fog = new THREE.FogExp2(club ? '#12060b' : '#06081e', club ? 0.0085 : 0.0055)

  const motions: Motion[] = []
  const layouts: ((aspect: number) => void)[] = []
  const maps = new Set<THREE.Texture>()
  const random = randomSequence(612)

  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy() || 1)
  function texture(source: HTMLCanvasElement, repeat = 1) {
    const map = new THREE.CanvasTexture(source)
    map.colorSpace = THREE.SRGBColorSpace
    map.anisotropy = maxAniso
    if (repeat !== 1) {
      map.wrapS = THREE.RepeatWrapping
      map.repeat.x = repeat
    }
    maps.add(map)
    return map
  }

  const quad = new THREE.PlaneGeometry()
  const cube = new THREE.BoxGeometry()
  const canQuad = new THREE.PlaneGeometry().translate(0, -0.44, 0)

  function mesh(
    geometry: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
    options: THREE.MeshBasicMaterialParameters,
  ) {
    const object = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial(options))
    object.position.set(x, y, z)
    room.add(object)
    return object
  }
  function panel(map: THREE.Texture, x: number, y: number, z: number, w: number, h: number, alphaTest = 0.05) {
    const object = mesh(quad, x, y, z, { map, transparent: true, alphaTest })
    object.scale.set(w, h, 1)
    return object
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: string) {
    const object = mesh(cube, x, y, z, { color })
    object.scale.set(w, h, d)
    return object
  }
  function arc(
    map: THREE.Texture,
    rBottom: number,
    rTop: number,
    height: number,
    y: number,
    z: number,
    span: number,
    options?: THREE.MeshBasicMaterialParameters,
  ) {
    const geo = new THREE.CylinderGeometry(rTop, rBottom, height, 112, 1, true, Math.PI - span / 2, span)
    return mesh(geo, 0, y, z, { map, side: THREE.BackSide, ...options })
  }

  const glowMap = texture(flare())
  const shaft = texture(beam())
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }

  // The roof, railings and stage apron share one InstancedMesh draw call for all point bulbs.
  const bulbs: THREE.Matrix4[] = []
  const colors: THREE.Color[] = []
  function lamp(
    x: number,
    y: number,
    z: number,
    color: string,
    size: number,
    angle?: number,
    width = 6,
    aimedCan?: THREE.Object3D,
    lensOffset = 0,
  ) {
    const bulbIdx = bulbs.length
    bulbs.push(new THREE.Matrix4().makeScale(size, size, 1).setPosition(x, y, z))
    colors.push(new THREE.Color(color))
    if (angle === undefined) return
    const rayLen = club ? 21.5 : 25.5
    const ray = mesh(quad, x, y, z - 0.01, { map: shaft, color, ...additive })
    ray.scale.set(width, rayLen, 1)
    ray.renderOrder = 2
    const mat = new THREE.Matrix4()
    motions.push((t, beat, bass) => {
      const sway = Math.sin(t * (club ? 0.34 : 0.52) + Math.abs(x) * 0.28) * (Math.sign(x) || 1) * (club ? 0.13 : 0.32)
      const a = angle + sway
      const ox = x + Math.sin(a) * lensOffset
      const oy = y - Math.cos(a) * lensOffset
      if (aimedCan) {
        aimedCan.rotation.z = a
        mat.makeScale(size, size, 1).setPosition(ox, oy, z + 0.08)
        lights.setMatrixAt(bulbIdx, mat)
        lightsMoved = true
      }
      ray.rotation.z = a
      ray.position.set(ox + (Math.sin(a) * rayLen) / 2, oy - (Math.cos(a) * rayLen) / 2, z - 0.01)
      ray.material.opacity =
        (0.38 + 0.12 * Math.cos(t + x) + bass * 0.24 + beat * 0.14) * (Math.abs(x) < 5.5 ? 0.52 : 0.94)
    })
  }

  function dome() {
    const bowlZ = 11
    const standTex = texture(stands(), 5)

    // Arena retaining parapet wall + three banked conical stadium seating tiers.
    const parapet = texture(
      surface(512, 128, g => {
        g.fillStyle = '#07091d'
        g.fillRect(0, 0, 512, 128)
        g.fillStyle = '#243c88'
        g.fillRect(0, 0, 512, 12)
        g.fillStyle = '#9ad8ff'
        g.fillRect(0, 3, 512, 3)
        g.fillStyle = '#12183a'
        for (let x = 0; x < 512; x += 32) g.fillRect(x, 16, 2, 112)
      }),
      18,
    )
    arc(parapet, 25.3, 25.3, 1.4, 3.05, bowlZ, 4.15)

    const tiers = [
      { r0: 25.4, r1: 29.0, h: 4.5, y: 5.95, span: 4.12 },
      { r0: 28.1, r1: 31.8, h: 4.5, y: 10.65, span: 4.18 },
      { r0: 30.9, r1: 34.8, h: 4.5, y: 15.35, span: 4.24 },
    ]
    for (const tier of tiers) {
      arc(standTex, tier.r0, tier.r1, tier.h, tier.y, bowlZ, tier.span)
    }
    // Dark soffit rings closing overhang steps between stadium decks.
    for (const [ri, ro, sy] of [
      [27.9, 29.2, 8.3],
      [30.7, 32.0, 13.0],
      [34.5, 37.5, 17.65],
    ] as const) {
      const soffit = mesh(new THREE.RingGeometry(ri, ro, 96, 1), 0, sy, bowlZ, {
        color: '#06081a',
        side: THREE.DoubleSide,
      })
      soffit.rotation.x = Math.PI / 2
    }

    // Enclosed architectural dome ceiling vault + curved space-frame ribs & truss rings.
    const vault = mesh(
      new THREE.SphereGeometry(37.5, 64, 20, 0, Math.PI * 2, 0, 1.12),
      0,
      13.6,
      bowlZ,
      { color: '#06081d', side: THREE.BackSide },
    )
    vault.scale.set(1.04, 0.36, 1.04)

    const steel = texture(truss(), 22)
    for (const r of [12.5, 18, 23.5, 29, 34.2]) {
      const domeDrop = (r * r) / 145
      const y = 24.4 - domeDrop
      arc(steel, r, r + 0.18, 0.78, y, bowlZ, 4.25, { transparent: true, alphaTest: 0.18 })
      // Grouped architectural lighting pods at structural nodes instead of uniform polka-dots.
      const pods = Math.round(r * 0.72)
      for (let i = -pods; i <= pods; i++) {
        if (Math.abs(i) % 3 === 2) continue
        const a = (i / pods) * 1.65
        const accent = Math.abs(i) % 6 === 0
        lamp(
          r * Math.sin(a),
          y - 0.42,
          bowlZ - r * Math.cos(a),
          accent ? '#f08cff' : '#749eff',
          accent ? 3.1 : 1.45,
        )
      }
    }
    // Curved meridian dome ribs following the vault curvature.
    for (let i = -12; i <= 12; i++) {
      const a = i * 0.118
      const ribGroup = new THREE.Group()
      ribGroup.position.set(0, 0, bowlZ)
      ribGroup.rotation.y = -a
      room.add(ribGroup)
      for (let seg = 0; seg < 4; seg++) {
        const rMid = 13.5 + seg * 5.6
        const yMid = 24.55 - (rMid * rMid) / 145
        const slope = Math.atan((2 * rMid) / 145)
        const strut = new THREE.Mesh(cube, new THREE.MeshBasicMaterial({ color: '#272c4d' }))
        strut.scale.set(0.16, 0.24, 5.8)
        strut.position.set(0, yMid, -rMid)
        strut.rotation.x = -slope
        ribGroup.add(strut)
      }
    }

    // Main curved panoramic LED video wall + top framing truss + seamless stage risers.
    const sky = texture(videoWall())
    arc(sky, 22, 22, 11.7, 10.45, 19, 1.24)
    arc(texture(truss(), 7), 22, 22, 0.56, 16.58, 19, 1.28, { transparent: true, alphaTest: 0.18 })

    // Main stage deck, backstage tiered riser bridging up to the video wall, and LED trim.
    box(0, 2, -0.6, 35, 4, 7.2, '#0c0d29')
    box(0, 4.38, -2.55, 27.6, 0.76, 1.9, '#101338')
    box(0, 4.78, -1.59, 27.6, 0.05, 0.08, '#7ea8ff')
    box(0, 3.98, 3.01, 35, 0.07, 0.1, '#c2e4ff')
    box(0, 3.62, 3.01, 35, 0.11, 0.1, '#7962ff')

    const stageGloss = texture(
      surface(512, 256, g => {
        const grad = g.createLinearGradient(0, 0, 0, 256)
        grad.addColorStop(0, '#181c52')
        grad.addColorStop(0.5, '#101238')
        grad.addColorStop(1, '#1a235e')
        g.fillStyle = grad
        g.fillRect(0, 0, 512, 256)
        g.globalCompositeOperation = 'lighter'
        glow(g, 256, 70, 220, 90, '#4f6bff38')
      }),
    )
    const mainTop = mesh(quad, 0, 4.01, -0.5, { map: stageGloss })
    mainTop.rotation.x = -Math.PI / 2
    mainTop.scale.set(34.8, 7, 1)

    // Thrust runway meeting the circular B-stage perimeter (z = 15, r = 3.5 -> edge at z = 12.0 at x = ±1.8).
    const runway = texture(
      surface(256, 512, g => {
        const gradient = g.createLinearGradient(0, 0, 256, 0)
        for (const [x, c] of [
          [0, '#9beaff'],
          [0.05, '#3b66d4'],
          [0.24, '#14174d'],
          [0.5, '#2b2878'],
          [0.76, '#14174d'],
          [0.95, '#3b66d4'],
          [1, '#9beaff'],
        ] as const) {
          gradient.addColorStop(x, c)
        }
        g.fillStyle = gradient
        g.fillRect(0, 0, 256, 512)
        g.fillStyle = '#8ad8ff24'
        for (let y = 32; y < 512; y += 48) g.fillRect(14, y, 228, 2)
        for (let i = 0; i < 240; i++) {
          g.fillStyle = '#99ecff16'
          g.fillRect(random() * 256, random() * 512, 12 + random() * 44, 1)
        }
      }),
    )
    box(0, 3.62, 7.45, 3.6, 0.76, 9.0, '#13133b')
    const deck = mesh(quad, 0, 4.015, 7.48, { map: runway })
    deck.rotation.x = -Math.PI / 2
    deck.scale.set(3.6, 9.04, 1)

    const paTex = texture(lineArray(false))

    for (const side of [-1, 1]) {
      // Runway side curbs & chase bulbs terminating cleanly at z = 11.96 on the B-stage rim.
      box(side * 1.8, 4.02, 7.48, 0.08, 0.11, 8.96, '#ccf6ff')
      for (let i = 0; i < 9; i++) lamp(side * 1.8, 4.08, 3.25 + i * 1.06, '#93dbff', 1.25)

      // Curved J-array PA speaker clusters flanking the main LED video wall.
      const pa = panel(paTex, side * 13.05, 12.6, 1.35, 1.75, 5.9, 0.12)
      pa.rotation.y = -side * 0.22

      // Stepped side wing IMAG LED columns seated cleanly on dark stage plinths.
      for (let i = 0; i < 4; i++) {
        const h = 9.9 - i * 1.55
        const x = side * (14.5 + i * 1.32)
        const z = 1.65 + i * 0.56
        box(x, 4.2, z - 0.05, 1.12, 0.42, 0.5, '#0c0f2e')
        const fin = panel(sky, x, 4.4 + h / 2, z, 1.0, h)
        fin.rotation.y = -side * 0.36
        lamp(x, 4.45 + h, z + 0.24, i % 2 ? '#7390ff' : '#eb78ff', 3.9, side * (i * 0.28 - 0.52), 4.2)
      }

      // Over-stage curved header moving-head spotlights.
      for (let i = 0; i < 7; i++) {
        const x = side * (1.55 + 1.86 * i)
        lamp(x, 16.32, -2.35 + (x * x) / 39, i % 2 ? '#a8eaff' : '#9c82ff', 3.4, side * (2.62 - i * 0.15), 4.8)
      }
      // Main stage apron footlights & upward fans (angled outward so center lyrics stay clear).
      for (let i = 0; i < 18; i++) {
        const x = side * (0.65 + i * 0.92)
        const shootUp = i >= 3 && i % 3 === 1
        lamp(
          x,
          4.18,
          2.9,
          i % 3 ? '#799dff' : '#ffd2ff',
          2.8,
          shootUp ? side * (2.94 - i * 0.042) : undefined,
          4.5,
        )
      }
    }

    // Multi-layered circular B-stage (z = 15, radius = 3.5).
    mesh(new THREE.CylinderGeometry(3.52, 3.56, 0.82, 88), 0, 3.6, 15, { color: '#171542' })
    const bTop = mesh(new THREE.CircleGeometry(3.5, 88), 0, 4.025, 15, { map: texture(bStageDeck()) })
    bTop.rotation.x = -Math.PI / 2
    for (const [y, r, col] of [
      [4.03, 3.52, '#c0efff'],
      [3.62, 3.55, '#6e7eff'],
      [3.24, 3.57, '#5878e8'],
    ] as const) {
      const ring = mesh(new THREE.TorusGeometry(r, 0.036, 6, 96), 0, y, 15, { color: col })
      ring.rotation.x = Math.PI / 2
    }
    for (let i = 0; i < 44; i++) {
      const a = (i * Math.PI * 2) / 44
      // Leave the runway throat (around a = PI, z = 11.5) free of rim bulbs.
      if (Math.abs(a - Math.PI) < 0.52) continue
      lamp(3.53 * Math.sin(a), 4.04, 15 + 3.53 * Math.cos(a), i % 4 === 0 ? '#d8b4ff' : '#84b4ff', 1.1)
    }

    // Grounded dark arena floor + subtle stage spill & security moat ring around B-stage.
    const floorMap = texture(
      surface(512, 512, g => {
        g.fillStyle = '#050618'
        g.fillRect(0, 0, 512, 512)
        g.globalCompositeOperation = 'lighter'
        glow(g, 256, 115, 250, 120, '#2a3ca842')
        glow(g, 256, 265, 125, 125, '#3b4ad048')
      }),
    )
    const arenaFloor = mesh(quad, 0, 2.42, 15, { map: floorMap })
    arenaFloor.rotation.x = -Math.PI / 2
    arenaFloor.scale.set(56, 30, 1)

    const moatBarricade = mesh(new THREE.TorusGeometry(4.25, 0.032, 5, 80), 0, 2.96, 15, { color: '#161d46' })
    moatBarricade.rotation.x = Math.PI / 2

    // Populate arena seating blocks (dark rim-lit crowd silhouettes + hand-held penlights)
    // AND all 3 sloped stadium bowl tiers with synchronized 3D penlights!
    const { crowdMesh, penlightMesh } = buildDomeAudience(
      texture(domeCrowdAtlas()),
      tiers,
      bowlZ,
      perf === 'eco',
    )
    room.add(crowdMesh)
    room.add(penlightMesh)
    motions.push((t, beat, bass, rhythm) => {
      const groove = rhythm.phase % GROOVE_WRAP
      for (const u of [crowdMesh.material.uniforms, penlightMesh.material.uniforms]) {
        u.time.value = t
        u.beat.value = beat
        u.bass.value = bass
        u.groove.value = groove
        u.lock.value = rhythm.lock
      }
      penlightMesh.material.uniforms.height.value = canvas.height
    })
  }

  function livehouse() {
    panel(texture(curtains()), 0, 9.2, -5.2, 54, 28)

    // Intimate enclosed livehouse brick side wings & flown PA speaker arrays.
    const brick = texture(clubBrick())
    const clubPa = texture(lineArray(true))
    for (const side of [-1, 1]) {
      const wing = panel(brick, side * 19.6, 8.8, 1.2, 10.5, 22, 0)
      wing.rotation.y = -side * 0.44
      const pa = panel(clubPa, side * 16.4, 11.8, 4.3, 1.75, 5.4, 0.12)
      pa.rotation.y = -side * 0.24
      // Vertical side truss support towers.
      const leg = panel(texture(truss(), 4), side * 18.8, 10.5, 3.6, 15.2, 0.56, 0.15)
      leg.rotation.z = Math.PI / 2
    }

    const rig = texture(truss(), 10)
    const light = texture(spotlight())
    const ampA = texture(backline(0))
    const ampB = texture(backline(1))

    // Overhead back & front lighting trusses with PAR cans physically aimed along their beams.
    for (const z of [-1.8, 3.8]) {
      const trussY = z > 0 ? 17.85 : 18.2
      panel(rig, 0, trussY, z, 48, 0.88, 0.15)
      for (let i = -5; i < 5; i++) {
        const x = (i + 0.5) * 3.75
        const clampY = trussY - 0.24
        const can = mesh(canQuad, x, clampY, z + 0.05, {
          map: light,
          transparent: true,
          alphaTest: 0.08,
        })
        can.scale.set(1.26, 1.86, 1)
        const baseAngle = -(Math.sign(x) || 1) * (0.08 + (Math.abs(i + 0.5) > 2 ? (Math.abs(i) % 3) * 0.18 : 0.07))
        lamp(
          x,
          clampY,
          z + 0.06,
          z > 0 ? '#ffd596' : '#ff5524',
          z > 0 ? 4.8 : 3.6,
          baseAngle,
          z > 0 ? 7.6 : 5.5,
          can,
          1.22,
        )
      }
    }

    // Stage substructure, polished stained-timber deck, bronze lip & tungsten apron footlights.
    box(0, 0, 0, 52, 6, 12, '#12070a')
    const wood = mesh(quad, 0, 3.01, 0, { map: texture(stageFloor()) })
    wood.rotation.x = -Math.PI / 2
    wood.scale.set(50, 12, 1)

    box(0, 2.98, 6.01, 52, 0.07, 0.12, '#b85c36')
    box(0, 2.72, 6.01, 52, 0.08, 0.08, '#431b14')
    for (let x = -21; x <= 21; x += 3) {
      box(x, 2.84, 6.02, 0.38, 0.1, 0.22, '#2a1310')
      box(x, 2.84, 6.12, 0.28, 0.06, 0.06, '#ffcf82')
      lamp(x, 2.84, 6.16, '#ff6d2e', 2.6)
    }

    // Keep true 1:1 instrument proportions across all screens; tuck side amps inward on narrow phones.
    const ampPlacements: { obj: THREE.Object3D; side: number; inner: boolean }[] = []
    for (const side of [-1, 1]) {
      // Angled front wedge stage monitors with perforated dark grille top & warm bevel catchlight.
      const monX = side * 5.6
      const monitor = box(monX, 3.44, 4.88, 2.9, 0.96, 1.38, '#110a0d')
      monitor.rotation.x = -0.3
      const grille = box(monX, 3.9, 4.74, 2.72, 0.06, 1.22, '#241619')
      grille.rotation.x = -0.3
      box(monX, 4.03, 5.34, 2.86, 0.035, 0.05, '#a85338')

      for (const [idx, baseX] of [10.0, 13.9].entries()) {
        const inner = idx === 0
        const stack = panel(inner ? ampA : ampB, side * baseX, 3 + 5.8 / 2, inner ? 1.3 : 1.55, 3.85, 5.8)
        stack.rotation.y = -side * (inner ? 0.11 : 0.18)
        ampPlacements.push({ obj: stack, side, inner })
        lamp(side * baseX, 8.5, 0.9, '#ff6830', 4.2, side * 2.66, 5.2)
      }
      // Warm upstage floor blinders spaced to keep vocal mic & drum kit silhouettes crisp.
      for (let i = 0; i < 4; i++) {
        lamp(side * (3.1 + 1.85 * i), 3.28, -1.1, '#ff7d35', 3.8, side * (2.88 - i * 0.22), 5.2)
      }
    }

    layouts.push(aspect => {
      const fit = Math.min(1, Math.max(0, (aspect - 0.45) / 0.85))
      for (const item of ampPlacements) {
        const x = item.inner ? 6.5 + 3.5 * fit : 10.2 + 3.7 * fit
        item.obj.position.x = item.side * x
      }
    })

    // 5-piece rock drum kit + proportional center-right vocal microphone stand.
    panel(texture(drums()), -2.1, 3 + 4.9 / 2, 1.55, 8.7, 4.9, 0.2)
    panel(texture(microphone()), 2.05, 3 + 4.05 / 2, 3.85, 2.55, 4.05, 0.34)

    // Front crowd barrier rail + warm smoky floor haze between stage and standing pit.
    box(0, 2.52, 7.35, 44, 0.07, 0.08, '#381918')
    box(0, 2.56, 7.35, 44, 0.025, 0.06, '#b8623b')
    for (let x = -18; x <= 18; x += 3.6) box(x, 1.65, 7.35, 0.07, 1.7, 0.07, '#1b0b0f')

    const hazeTex = texture(
      surface(512, 128, g => {
        const grad = g.createLinearGradient(0, 0, 0, 128)
        grad.addColorStop(0, '#ff853a00')
        grad.addColorStop(0.48, '#ff6d2838')
        grad.addColorStop(1, '#26091000')
        g.fillStyle = grad
        g.fillRect(0, 0, 512, 128)
      }),
    )
    for (const [hz, hy, op] of [
      [7.8, 3.25, 0.62],
      [10.2, 3.38, 0.48],
      [13.4, 3.52, 0.38],
      [16.8, 3.68, 0.28],
    ] as const) {
      const mist = mesh(quad, 0, hy, hz, { map: hazeTex, ...additive, opacity: op })
      mist.scale.set(48, 3.2, 1)
      mist.renderOrder = 1
    }

    // 4 depth rows of standing livehouse fans with exact 1:1 AUDIENCE_ASPECT pixel proportions.
    const crowdGeo = new THREE.PlaneGeometry(1, 1, 112, 5)
    const rows = [
      { z: 8.4, y: 2.38, h: 5.15 },
      { z: 11.4, y: 2.56, h: 5.25 },
      { z: 14.8, y: 2.82, h: 5.38 },
      { z: 18.4, y: 3.16, h: 5.55 },
    ]
    rows.forEach((row, i) => {
      const w = row.h * AUDIENCE_ASPECT
      const map = texture(audience(i))
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          map: { value: map },
          time: { value: 0 },
          beat: { value: 0 },
          bass: { value: 0 },
          groove: { value: 0 },
          lock: { value: 0 },
          rowSeed: { value: i * 1.73 },
        },
        transparent: true,
        depthWrite: true,
        alphaTest: 0.35,
        vertexShader: `
          uniform float time, beat, bass, groove, lock, rowSeed;
          varying vec2 vUv;
          float hash(float n) { return fract(sin(n * 12.9898 + rowSeed) * 43758.5453); }
          // On the beat: feet land on it (the cusp), bodies peak between beats.
          // Each fan is a little early or late, and a few bounce half-time.
          float groovePhase(float fan) {
            float h = hash(fan + 7.13);
            float g = groove + (h - 0.5) * 0.14;
            return h > 0.8 ? g * 0.5 : g;
          }
          void main() {
            vUv = uv;
            vec3 p = position;
            // Decorrelate adjacent fans across X while anchoring lower torsos solidly at bottom.
            float col = uv.x * 40.0;
            float fanA = floor(col);
            float fanB = fanA + 1.0;
            float f = smoothstep(0.15, 0.85, fract(col));
            float phaseA = fanA * 2.39996 + rowSeed;
            float phaseB = fanB * 2.39996 + rowSeed;
            float liftMask = smoothstep(0.06, 0.52, uv.y);

            float bobA = (0.011 + 0.006 * sin(fanA * 1.7)) * sin(time * 3.4 + phaseA);
            float bobB = (0.011 + 0.006 * sin(fanB * 1.7)) * sin(time * 3.4 + phaseB);
            float jumpA = beat * (0.014 + 0.014 * fract(sin(fanA * 12.9898 + rowSeed) * 43758.5453));
            float jumpB = beat * (0.014 + 0.014 * fract(sin(fanB * 12.9898 + rowSeed) * 43758.5453));
            float swayA = 0.0022 * sin(time * 1.85 + phaseA);
            float swayB = 0.0022 * sin(time * 1.85 + phaseB);

            float drive = clamp(0.45 + bass * 1.1, 0.45, 1.25);
            float gA = groovePhase(fanA);
            float gB = groovePhase(fanB);
            float hopA = (0.017 + 0.014 * hash(fanA + 3.1)) * abs(sin(3.14159265 * gA)) * drive + jumpA * 0.3;
            float hopB = (0.017 + 0.014 * hash(fanB + 3.1)) * abs(sin(3.14159265 * gB)) * drive + jumpB * 0.3;
            float rockA = 0.0028 * sin(3.14159265 * gA);
            float rockB = 0.0028 * sin(3.14159265 * gB);

            p.y += mix(mix(bobA + jumpA, bobB + jumpB, f), mix(hopA, hopB, f), lock) * liftMask;
            p.x += mix(mix(swayA, swayB, f), mix(rockA, rockB, f), lock) * liftMask;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }
        `,
        fragmentShader: `
          uniform sampler2D map;
          varying vec2 vUv;
          void main() {
            vec4 tex = texture2D(map, vUv);
            if (tex.a < 0.35) discard;
            gl_FragColor = tex;
          }
        `,
      })
      const people = new THREE.Mesh(crowdGeo, mat)
      people.position.set(0, row.y, row.z)
      people.scale.set(w, row.h, 1)
      room.add(people)
      motions.push((t, beat, bass, rhythm) => {
        mat.uniforms.time.value = t
        mat.uniforms.beat.value = beat
        mat.uniforms.bass.value = bass
        mat.uniforms.groove.value = rhythm.phase % GROOVE_WRAP
        mat.uniforms.lock.value = rhythm.lock
      })
    })
  }

  let lightsMoved = false
  // Placeholder reference assigned right after venue builders push all bulbs.
  let lights!: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>

  if (club) livehouse()
  else dome()

  lights = new THREE.InstancedMesh(quad, new THREE.MeshBasicMaterial({ map: glowMap, ...additive }), bulbs.length)
  bulbs.forEach((matrix, i) => {
    lights.setMatrixAt(i, matrix)
    lights.setColorAt(i, colors[i])
  })
  lights.renderOrder = 3
  room.add(lights)
  motions.push((_, beat, bass) => {
    lights.material.opacity = 0.84 + beat * 0.45 + bass * 0.16
    if (lightsMoved) {
      lights.instanceMatrix.needsUpdate = true
      lightsMoved = false
    }
  })

  // True 1:1 world proportions on every aspect ratio (no room.scale.x distortion).
  let camBaseY = club ? 7.55 : 8.35
  let camBaseZ = club ? 30.5 : 31.5
  let lookY = club ? 7.75 : 8.0
  let swaySpan = 1.6

  return {
    resize() {
      const w = canvas.clientWidth, h = canvas.clientHeight
      if (!w || !h) return
      const ratio = Math.min(
        devicePixelRatio,
        3840 / w,
        (perf === 'eco' ? 720 : perf === 'balanced' ? 1080 : 1620) / h,
      )
      renderer.setSize(Math.round(w * ratio), Math.round(h * ratio), false)
      const aspect = w / h
      camera.aspect = aspect
      const narrow = Math.max(0, Math.min(1, (1.38 - aspect) / 0.92))
      if (club) {
        camera.fov = 43 + narrow * 10
        camBaseY = 7.55 + narrow * 0.3
        camBaseZ = 30.5 + narrow * 4.0
        lookY = 7.75 - narrow * 0.15
      } else {
        camera.fov = 45 + narrow * 10.5
        camBaseY = 8.35 + narrow * 0.75
        camBaseZ = 31.5 + narrow * 3.8
        lookY = 8.0 - narrow * 0.3
      }
      swaySpan = 1.65 * Math.min(1.15, Math.max(0.45, aspect / 1.5))
      for (const layout of layouts) layout(aspect)
      camera.updateProjectionMatrix()
    },
    draw(t: number, beat: number, bass: number, rhythm: Rhythm = { phase: 0, lock: 0 }) {
      camera.position.set(
        Math.sin(t * 0.19) * swaySpan,
        camBaseY + 0.26 * Math.sin(t * 0.29),
        camBaseZ + 0.72 * Math.sin(t * 0.22),
      )
      camera.lookAt(0, lookY, 0)
      for (const motion of motions) motion(t, beat, bass, rhythm)
      renderer.render(scene, camera)
    },
    dispose() {
      const geometries = new Set<THREE.BufferGeometry>([canQuad])
      room.traverse(obj => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
          geometries.add(obj.geometry)
          obj.material.dispose()
        }
      })
      for (const geometry of geometries) geometry.dispose()
      for (const map of maps) map.dispose()
      lights.dispose()
      // React can remount the renderer on the same canvas. Clear the additive
      // blending and texture unpack state left by the last frame.
      renderer.resetState()
      context.pixelStorei(context.UNPACK_FLIP_Y_WEBGL, false)
      renderer.dispose()
    },
  }
}

/**
 * Builds the Dome audience in two synchronized GPU draw calls:
 * 1) `crowdMesh`: depth-writing dark rim-lit human upper-body silhouettes across
 *    organized arena seating blocks (occluding the lower base of the B-stage and
 *    grounding foreground fans).
 * 2) `penlightMesh`: wrist-hinged LED penlights held in each arena fan's hand(s)
 *    PLUS thousands of 3D penlights across all 3 banked stadium bowl tiers,
 *    rippling outward in a radial concert wave.
 */
export function buildDomeAudience(
  atlas: THREE.Texture,
  tiers: { r0: number; r1: number; h: number; y: number; span: number }[],
  bowlZ: number,
  eco: boolean,
) {
  const random = randomSequence(135)
  const crowdPos: number[] = []
  const crowdUv: number[] = []
  const crowdMeta: number[] = [] // phase, bounceAmp
  const crowdIndices: number[] = []

  const sticks: PenlightSeed[] = []

  // 1. Hex-Staggered Arena Floor Seating Blocks (eliminating straight grid cornrows).
  const rowStepZ = eco ? 0.76 : 0.54
  const colStepX = eco ? 0.76 : 0.56
  let quadCount = 0
  let rowIndex = 0

  for (let z = 1.85; z <= 28.5; z += rowStepZ, rowIndex++) {
    const stagger = (rowIndex % 2) * colStepX * 0.5
    const floorY = 2.42 + Math.max(0, z - 19.0) * 0.145
    for (let x = -24.4; x <= 24.4; x += colStepX) {
      const jx = x + stagger + (random() - 0.5) * colStepX * 0.88
      const jz = z + (random() - 0.5) * rowStepZ * 0.82
      const ax = Math.abs(jx)

      // Keep clear of main stage box (x ∈ [-18.2, 18.2], z < 3.55) while wrapping around outer wings.
      if (jz < 3.58 && ax < 18.4) continue
      // Keep inside the circular stadium retaining wall.
      if (Math.hypot(jx, jz - bowlZ) > 24.55) continue
      // Security moat around thrust runway and circular center B-stage.
      if (jz < 12.15 && ax < 2.52) continue
      if (Math.hypot(jx, jz - 15) < 4.38) continue
      // Subtle realistic arena aisles (narrow walkways between blocks).
      if ((ax > 7.85 && ax < 8.32) || (ax > 15.35 && ax < 15.82)) continue
      if (ax > 4.65 && jz > 14.76 && jz < 15.22) continue
      if (random() < 0.07) continue

      const scale = 0.92 + random() * 0.25
      const hw = 0.39 * scale
      const hh = 1.02 * scale
      const tile = Math.floor(random() * 4)
      const u0 = tile * 0.25
      const u1 = u0 + 0.25
      const flip = random() < 0.5

      // Radial stadium wave phase + natural per-fan human timing variance.
      const radial = Math.hypot(jx * 0.78, jz - 6.0)
      const jitter = (random() - 0.5) * 1.45
      const phase = radial * 0.36 + jitter
      const amp = 0.055 + random() * 0.04

      const base = quadCount * 4
      crowdPos.push(
        jx - hw, floorY, jz,
        jx + hw, floorY, jz,
        jx + hw, floorY + hh, jz,
        jx - hw, floorY + hh, jz,
      )
      crowdUv.push(
        flip ? u1 : u0, 0,
        flip ? u0 : u1, 0,
        flip ? u0 : u1, 1,
        flip ? u1 : u0, 1,
      )
      for (let v = 0; v < 4; v++) crowdMeta.push(phase, v >= 2 ? amp : 0)
      crowdIndices.push(base, base + 1, base + 2, base, base + 2, base + 3)
      quadCount++

      // Hand-held penlight(s) anchored to this fan's raised hand(s).
      const dual = tile === 3 || random() < 0.28
      const armSide = (tile % 2 === 0 ? 1 : -1) * (flip ? -1 : 1)
      const hands = dual ? [-1, 1] : [armSide]
      for (const hSide of hands) {
        sticks.push({
          x: jx + hSide * hw * (0.48 + random() * 0.16),
          y: floorY + hh * (0.86 + random() * 0.18),
          z: jz - 0.03,
          phase,
          scale: 0.9 + random() * 0.26,
          colorIdx: Math.floor(random() * 5),
          jitter: (random() - 0.5) * 0.38,
        })
      }
    }
  }

  // 2. Dense Sold-Out 3D Penlights Across All 3 Banked Conical Stadium Bowl Tiers.
  tiers.forEach((tier, tIdx) => {
    const rowCount = eco ? 8 : 15
    const angStep = eco ? 0.024 : 0.0115
    for (let rIdx = 0; rIdx < rowCount; rIdx++) {
      const frac = (rIdx + 0.5) / rowCount
      const seatFrac = 0.16 + frac * 0.81
      const radius = tier.r0 + (tier.r1 - tier.r0) * seatFrac - 0.16
      const y = tier.y - tier.h * 0.5 + tier.h * seatFrac + 0.1

      for (let a = -tier.span * 0.49; a <= tier.span * 0.49; a += angStep) {
        if (Math.abs(a) < 0.56) continue
        // Skip the 8 radial stair aisles & vomitory portals matching stands() UV repeat = 5.
        const u = (a / tier.span + 0.5) * 5
        const secLocal = (u - Math.floor(u)) * 8
        const inSec = secLocal - Math.floor(secLocal)
        if (inSec < 0.075 || inSec > 0.965) continue
        const secIdx = Math.floor(secLocal)
        if (secIdx % 2 === 1 && frac > 0.38 && frac < 0.7 && inSec > 0.42 && inSec < 0.61) continue
        if (random() < (eco ? 0.22 : 0.14)) continue

        const ja = a + (random() - 0.5) * angStep * 0.88
        const px = radius * Math.sin(ja)
        const pz = bowlZ - radius * Math.cos(ja)
        const radial = Math.hypot(px * 0.78, pz - 6.0)
        sticks.push({
          x: px,
          y: y + (random() - 0.5) * 0.16,
          z: pz,
          phase: radial * 0.36 + tIdx * 0.32 + (random() - 0.5) * 1.5,
          scale: 0.85 + random() * 0.32,
          colorIdx: Math.floor(random() * 5),
          jitter: (random() - 0.5) * 0.42,
        })
      }
    }
  })

  const crowdGeo = new THREE.BufferGeometry()
  crowdGeo.setAttribute('position', new THREE.Float32BufferAttribute(crowdPos, 3))
  crowdGeo.setAttribute('uv', new THREE.Float32BufferAttribute(crowdUv, 2))
  crowdGeo.setAttribute('aMeta', new THREE.Float32BufferAttribute(crowdMeta, 2))
  crowdGeo.setIndex(crowdIndices)

  const crowdMat = new THREE.ShaderMaterial({
    uniforms: {
      map: { value: atlas },
      time: { value: 0 },
      beat: { value: 0 },
      bass: { value: 0 },
      groove: { value: 0 },
      lock: { value: 0 },
    },
    transparent: true,
    depthWrite: true,
    alphaTest: 0.42,
    vertexShader: `
      attribute vec2 aMeta;
      uniform float time, beat, bass, groove, lock;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec3 p = position;
        float phase = aMeta.x;
        float amp = aMeta.y;
        if (amp > 0.0) {
          // Locked: hop on the beat, the far stands a touch behind (sound takes
          // time to cross the bowl), each fan slightly early or late.
          float g = groove - phase * 0.012 + (fract(phase * 3.71) - 0.5) * 0.12;
          float drive = clamp(0.45 + bass * 1.1, 0.45, 1.25);
          float hop = 1.55 * abs(sin(3.14159265 * g)) * drive + 0.45 * beat;
          float free = 0.65 * sin(time * 3.2 - phase) + 1.35 * beat;
          p.y += amp * mix(free, hop, lock);
          p.x += amp * mix(0.35 * sin(time * 1.6 - phase), 0.28 * sin(3.14159265 * g), lock);
        }
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D map;
      varying vec2 vUv;
      void main() {
        vec4 tex = texture2D(map, vUv);
        if (tex.a < 0.42) discard;
        gl_FragColor = tex;
      }
    `,
  })
  const crowdMesh = new THREE.Mesh(crowdGeo, crowdMat)

  const palette = [
    [0.24, 0.58, 1.0],
    [0.18, 0.9, 1.0],
    [0.64, 0.38, 1.0],
    [1.0, 0.34, 0.82],
    [0.58, 0.74, 1.0],
  ]
  const pPos = new Float32Array(sticks.length * 3)
  const pCol = new Float32Array(sticks.length * 3)
  const pAttr = new Float32Array(sticks.length * 3) // phase, scale, restTilt

  sticks.forEach((s, i) => {
    const i3 = i * 3
    pPos[i3] = s.x
    pPos[i3 + 1] = s.y
    pPos[i3 + 2] = s.z
    const base = palette[s.colorIdx]
    const bright = 0.62 + random() * 0.44
    pCol[i3] = base[0] * bright
    pCol[i3 + 1] = base[1] * bright
    pCol[i3 + 2] = base[2] * bright
    pAttr[i3] = s.phase
    pAttr[i3 + 1] = s.scale
    pAttr[i3 + 2] = s.jitter
  })

  const penGeo = new THREE.BufferGeometry()
  penGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3))
  penGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3))
  penGeo.setAttribute('aPen', new THREE.BufferAttribute(pAttr, 3))

  const penMat = new THREE.ShaderMaterial({
    uniforms: {
      time: { value: 0 },
      beat: { value: 0 },
      bass: { value: 0 },
      groove: { value: 0 },
      lock: { value: 0 },
      height: { value: 900 },
    },
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 aPen;
      uniform float time, beat, bass, groove, lock, height;
      varying vec3 vTint;
      varying float vSwing;
      void main() {
        float phase = aPen.x;
        float sizeScale = aPen.y;
        float restTilt = aPen.z;
        vec3 p = position;
        // Locked: one swing per beat, resting at each side on the beat and
        // snapping across between, the far stands a touch behind.
        float g = groove - phase * 0.012;
        float c = cos(3.14159265 * g);
        float swing = sign(c) * pow(abs(c), 0.55);
        float wave = mix(sin(time * 3.2 - phase), swing, lock);
        vSwing = restTilt + 0.46 * wave * step(0.001, time + beat) + 0.16 * (1.0 - 0.7 * lock) * sin(time * 4.8 + phase * 1.7);
        p.y += 0.08 * wave * step(0.001, time + beat) + 0.16 * beat;
        p.x += vSwing * 0.09;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(height * 0.54 * sizeScale / max(1.5, -mv.z), 3.0, 66.0);
        vTint = color * (0.88 + 0.36 * beat);
      }
    `,
    fragmentShader: `
      varying vec3 vTint;
      varying float vSwing;
      void main() {
        // Wrist-hinged slender LED lightstick with hot filament core & soft atmospheric bloom.
        vec2 p = gl_PointCoord - vec2(0.5, 0.5);
        float s = sin(vSwing), c = cos(vSwing);
        vec2 local = p - vec2(0.0, 0.28);
        vec2 r = vec2(local.x * c + local.y * s, -local.x * s + local.y * c);
        float segY = clamp(r.y, -0.47, -0.02);
        float d = length(vec2(r.x, r.y - segY));
        float core = 1.0 - smoothstep(0.008, 0.026, d);
        float tube = 1.0 - smoothstep(0.018, 0.052, d);
        float halo = exp(-d * 8.2);
        float alpha = 0.88 * tube + 0.30 * halo;
        if (alpha < 0.014) discard;
        vec3 col = mix(vTint, vec3(1.0), core * 0.76);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  })
  const penlightMesh = new THREE.Points(penGeo, penMat)
  penlightMesh.renderOrder = 1

  return { crowdMesh, penlightMesh }
}
