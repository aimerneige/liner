import * as THREE from 'three'
import type { Settings } from '../../core/store'
import { beam, flare, randomSequence, stands, surface, truss, videoWall } from './textures'
import { audience, backline, curtains, drums, microphone, spotlight } from './club'

export type Venue = 'live' | 'livehouse'
type Motion = (time: number, beat: number, bass: number) => void

// Stage centre is the origin. +Z runs along the thrust towards the audience.
export function createConcert(canvas: HTMLCanvasElement, venue: Venue, perf: Settings['perf']) {
  const context = canvas.getContext('webgl2', { alpha: false, antialias: perf === 'high' })
  if (!context) return
  const renderer = new THREE.WebGLRenderer({ canvas, context })
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(45, 1, 0.15, 140)
  const room = new THREE.Group()
  scene.add(room)
  const club = venue === 'livehouse'
  scene.background = new THREE.Color(club ? '#13080d' : '#080a24')
  const motions: Motion[] = []
  const layouts: ((scale: number) => void)[] = []
  const maps = new Set<THREE.Texture>()
  const random = randomSequence(612)
  function texture(source: HTMLCanvasElement, repeat = 1) {
    const map = new THREE.CanvasTexture(source)
    map.colorSpace = THREE.SRGBColorSpace
    map.wrapS = THREE.RepeatWrapping
    map.repeat.x = repeat
    maps.add(map)
    return map
  }

  const quad = new THREE.PlaneGeometry()
  const cube = new THREE.BoxGeometry()
  function mesh(geometry: THREE.BufferGeometry, x: number, y: number, z: number, options: THREE.MeshBasicMaterialParameters) {
    const object = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial(options))
    object.position.set(x, y, z)
    room.add(object)
    return object
  }
  function panel(map: THREE.Texture, x: number, y: number, z: number, w: number, h: number) {
    const object = mesh(quad, x, y, z, { map, transparent: true, alphaTest: 0.05 })
    object.scale.set(w, h, 1)
    return object
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: string) {
    const object = mesh(cube, x, y, z, { color })
    object.scale.set(w, h, d)
    return object
  }
  function arc(map: THREE.Texture, radius: number, height: number, y: number, z: number, span: number) {
    const geo = new THREE.CylinderGeometry(radius, radius, height, 96, 1, true, Math.PI - span / 2, span)
    return mesh(geo, 0, y, z, { map, side: THREE.BackSide, alphaTest: 0.25 })
  }

  const glow = texture(flare())
  const shaft = texture(beam())
  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }
  // The roof, railings and stage apron share one draw call for all their bulbs.
  const bulbs: THREE.Matrix4[] = []
  const colors: THREE.Color[] = []
  function lamp(x: number, y: number, z: number, color: string, size: number, angle?: number, width = 6) {
    bulbs.push(new THREE.Matrix4().makeScale(size, size, 1).setPosition(x, y, z))
    colors.push(new THREE.Color(color))
    if (angle === undefined) return
    const ray = mesh(quad, x, y, z - .01, { map: shaft, color, ...additive })
    ray.scale.set(width, club ? 22 : 26, 1)
    ray.renderOrder = 1
    motions.push((t, beat, bass) => {
      const a = angle + Math.sin(t * (club ? .32 : .58) + Math.abs(x) * .3) * Math.sign(x) * (club ? .11 : .36)
      ray.rotation.z = a
      ray.position.set(x + Math.sin(a) * ray.scale.y / 2, y - Math.cos(a) * ray.scale.y / 2, z - .01)
      ray.material.opacity = (.43 + .13 * Math.cos(t + x) + bass * .25 + beat * .12) * (Math.abs(x) < 6 ? .55 : 1)
    })
  }

  function dome() {
    const balcony = texture(stands(), 6)
    for (let i = 0; i < 3; i++) arc(balcony, 26 + i * 2, 4.9, 5 + i * 5, 10, 3.6)
    const steel = texture(truss(), 24)
    for (let r = 12; r < 34; r += 5) {
      const y = 24 - r * .15
      arc(steel, r, .85, y, 10, 4)
      for (let i = -25; i <= 25; i++) {
        const a = i * .055
        lamp(r * Math.sin(a), y - .48, 10 - r * Math.cos(a), i % 4 ? '#7395ff' : '#ff90fb', i % 4 ? 1.6 : 3.7)
      }
    }
    for (let i = -15; i <= 15; i++) {
      const a = i * .091
      const rib = box(22 * Math.sin(a), 20.7, 10 - 22 * Math.cos(a), .14, .24, 21, '#303455')
      rib.rotation.order = 'YXZ'
      rib.rotation.set(-.15, -a, 0)
    }

    const sky = texture(videoWall())
    arc(sky, 22, 10.6, 10.9, 19, 1.25)
    arc(texture(truss(), 6), 22, .57, 16.55, 19, 1.32)
    box(0, 2, -.5, 34, 4, 7, '#10102f')
    box(0, 4.9, -3.5, 27, 1.8, .1, '#07081c')
    box(0, 3.97, 3, 34, .06, .1, '#bddeff')
    box(0, 3.64, 3, 34, .12, .1, '#795eff')
    const runway = texture(surface(256, 512, g => {
      const gradient = g.createLinearGradient(0, 0, 256, 0)
      for (const [x, c] of [[0, '#7bdfff'], [.03, '#385fc6'], [.27, '#171757'], [.5, '#433799'], [.85, '#1e2875'], [1, '#a597ff']] as const)
        gradient.addColorStop(x, c)
      g.fillStyle = gradient
      g.fillRect(0, 0, 256, 512)
      for (let i = 0; i < 350; i++) {
        g.fillStyle = '#99ecff18'
        g.fillRect(random() * 256, random() * 512, random() * 60, 1)
      }
    }))
    const deck = mesh(quad, 0, 4.01, 9, { map: runway })
    deck.rotation.x = -Math.PI / 2
    deck.scale.set(3.8, 13, 1)
    for (const side of [-1, 1]) {
      box(side * 1.9, 4, 7.55, .08, .12, 9.1, '#cafaff')
      for (let i = 0; i < 10; i++) lamp(side * 1.9, 4.08, 3 + i * 1.05, '#93dbff', 1.4)
      for (let i = 0; i < 5; i++) {
        const h = 10 - i * 1.45
        const x = side * (13.7 + i * 1.12)
        const z = 1.5 + i * .46
        const fin = panel(sky, x, 5 + h / 2, z, .9, h)
        fin.rotation.y = -side * .35
        lamp(x, 5 + h, z + .3, i % 2 ? '#728aff' : '#eb75ff', 4.2, side * (i * .32 - .6), 4)
      }
      for (let i = 0; i < 7; i++) {
        const x = side * (1.5 + 1.88 * i)
        lamp(x, 16.28, -2.4 + x*x / 39, i % 2 ? '#a8eaff' : '#9e84ff', 3.6, side * (2.6 - i * .16), 5)
      }
      for (let i = 0; i < 19; i++) {
        const x = side * (.6 + i * .89)
        lamp(x, 4.4, 2.8, i % 3 ? '#799dff' : '#ffd2ff', 3.4, i % 3 === 1 ? side * (3.02 - i * .047) : undefined)
      }
    }
    mesh(new THREE.CylinderGeometry(3.5, 3.5, .65, 80), 0, 3.71, 15, { color: '#2a2367' })
    for (const [y, r] of [[4.06, 3.5], [3.7, 3.5], [4.06, 3.2], [4.06, 2.5]]) {
      const ring = mesh(new THREE.TorusGeometry(r, .04, 5, 90), 0, y, 15, { color: '#b2e9ff' })
      ring.rotation.x = Math.PI / 2
    }
    for (let i = 0; i < 48; i++) {
      const a = i * Math.PI / 24
      lamp(3.5 * Math.sin(a), 4.04, 15 + 3.5 * Math.cos(a), '#84afff', 1.15)
    }
    const sticks = penlights(perf === 'eco' ? 5000 : 11500)
    room.add(sticks)
    motions.push((t, beat) => {
      sticks.material.uniforms.time.value = t
      sticks.material.uniforms.beat.value = beat
      sticks.material.uniforms.height.value = canvas.height * Math.sqrt(room.scale.x)
    })
  }

  function livehouse() {
    // Keep instrument proportions while narrowing the space between them on phones.
    function gear(map: THREE.Texture, x: number, z: number, w: number, h: number) {
      const object = panel(map, x, 3 + h / 2, z, w, h)
      layouts.push(scale => {
        const size = Math.min(1, Math.sqrt(scale))
        object.scale.set(w * size / scale, h * size, 1)
        object.position.y = 3 + h * size / 2
      })
    }
    panel(texture(curtains()), 0, 9, -5, 62, 29)
    const rig = texture(truss(), 9)
    const light = texture(spotlight())
    const amp = texture(backline())
    for (const z of [-2, 4]) {
      panel(rig, 0, 18.2, z, 54, .92)
      for (let i = -6; i < 6; i++) {
        const x = (i + .5) * 3.95
        const can = panel(light, x, 17.06, z, 1.35, 1.95)
        layouts.push(scale => { can.scale.x = 1.35 / Math.sqrt(scale) })
        lamp(x, 16.44, z + .1, z > 0 ? '#ffd598' : '#ff5929', z > 0 ? 6 : 4,
          -Math.sign(x) * (.16 + Math.abs(i) % 3 * .22), z > 0 ? 9 : 6)
      }
    }
    box(0, 0, 0, 50, 6, 12, '#170d11')
    box(0, 2.98, 6, 50, .06, .1, '#b05532')
    for (let x = -21; x <= 21; x += 3) {
      box(x, 2.8, 6, .36, .09, .2, '#ffc776')
      lamp(x, 2.8, 6.14, '#ff682d', 3.2)
    }
    for (const side of [-1, 1]) {
      const monitor = box(side * 6.9, 3.5, 4.9, 3.4, 1.1, 1.5, '#0e090e')
      monitor.rotation.x = -.28
      box(side * 6.9, 4.15, 5.44, 3.4, .03, .06, '#8c4235')
      for (const x of [11.2, 15.5]) {
        gear(amp, side * x, 1.1, 4.1, 6.2)
        lamp(side * x, 8.9, 1, '#ff713b', 6, side * 2.65)
      }
      for (let i = 0; i < 5; i++) lamp(side * (2 + 1.65*i), 3.4, -.8, '#ff9e49', 7, side * (2.9 - i * .22))
    }
    gear(texture(drums()), -3.7, 1.6, 9.6, 5.25)
    gear(texture(microphone()), 2.35, 4.5, 3.6, 5.52)
    for (let i = 0; i < 3; i++) {
      const people = panel(texture(audience(i)), 0, 2.2 + i * .58, 12 + i * 4, 46 - i * 9, 7 - i * .7)
      layouts.push(scale => { people.scale.x = (46 - i * 9) * Math.max(1, .9 / scale) })
      motions.push((t, beat) => {
        people.position.x = Math.sin(t * 1.2 + i) * .19
        people.position.y = 2.2 + i * .58 + Math.sin(t * 2 + i) * .06 + beat * .08
      })
    }
  }

  if (club) livehouse()
  else dome()
  const lights = new THREE.InstancedMesh(quad, new THREE.MeshBasicMaterial({ map: glow, ...additive }), bulbs.length)
  bulbs.forEach((matrix, i) => {
    lights.setMatrixAt(i, matrix)
    lights.setColorAt(i, colors[i])
  })
  lights.renderOrder = 2
  room.add(lights)
  motions.push((_, beat, bass) => { lights.material.opacity = .86 + beat * .48 + bass * .16 })
  return {
    resize() {
      const w = canvas.clientWidth, h = canvas.clientHeight
      if (!w || !h) return
      const ratio = Math.min(devicePixelRatio, 3840 / w, (perf === 'eco' ? 720 : perf === 'balanced' ? 1080 : 1620) / h)
      renderer.setSize(Math.round(w * ratio), Math.round(h * ratio), false)
      camera.aspect = w / h
      room.scale.x = Math.min(1.4, Math.max(.38, camera.aspect / 1.6))
      for (const layout of layouts) layout(room.scale.x)
      camera.updateProjectionMatrix()
    },
    draw(t: number, beat: number, bass: number) {
      camera.position.set(Math.sin(t * .19) * room.scale.x * 1.75, 8 + .28 * Math.sin(t * .29), 32 + .75 * Math.sin(t * .22))
      camera.lookAt(0, 8, 0)
      for (const motion of motions) motion(t, beat, bass)
      renderer.render(scene, camera)
    },
    dispose() {
      const geometries = new Set<THREE.BufferGeometry>()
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

// A single draw call for the floor audience. Each point holds a soft halo and
// a bright baton whose angle follows the music, with a phase lag by row.
function penlights(count: number) {
  const random = randomSequence(135)
  const positions = [], colors = []
  const palette = [[.22,.54,1], [.2,.88,1], [.62,.34,1], [1,.32,.79], [.64,.72,1]]
  for (let i = 0; i < count; i++) {
    const x = (random() - .5) * 48, z = 2.8 + random() * 23
    if ((z < 15 && Math.abs(x) < 2.2) || Math.hypot(x, z - 15) < 4.4) continue
    positions.push(x, 3.02 + random() * .86 + Math.max(0, z - 18) * .19, z)
    colors.push(...palette[i % palette.length].map(c => c * (.4 + random() * .65)))
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  const material = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, beat: { value: 0 }, height: { value: 0 } },
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      uniform float time, beat, height;
      varying vec3 tint;
      varying float swing;
      void main() {
        vec4 pos = modelViewMatrix * vec4(position, 1.);
        float phase = position.x * .47 + position.z * .68;
        swing = .42 * sin(time * 3. + phase) + .24 * sin(time * 4. + position.y * 35.);
        pos.y += .12 * sin(time * 3. + phase) + .23 * beat;
        pos.x += swing * .22;
        gl_Position = projectionMatrix * pos;
        gl_PointSize = height * (.32 + .35 * smoothstep(8., 25., position.z)) / -pos.z;
        tint = color * (.75 + .28 * beat);
      }`,
    fragmentShader: `
      varying vec3 tint;
      varying float swing;
      void main() {
        vec2 p = gl_PointCoord - .5;
        p.x += p.y * swing;
        float d = length(vec2(p.x, max(abs(p.y) - .16, 0.)));
        gl_FragColor = vec4(tint, .86 * (1. - smoothstep(.018, .062, d)) + .2 * exp(-d * 13.));
      }`,
  })
  return new THREE.Points(geometry, material)
}
