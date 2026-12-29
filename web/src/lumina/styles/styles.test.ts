import { afterEach, describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { DEFAULT_SETTINGS, STYLE_KEYS, useStore } from '../core/store'
import { STYLE_FONT } from '../core/fonts'
import {
  ARC_RADIUS,
  ARC_SPAN,
  FLOOR_Y,
  arcPointOnRibbon,
  computeLeadUV,
  computeMirroredCameraPose,
  createArcRibbonGeometry,
  createCrystalGeometry,
} from './prismMath'
import { formatLyricTokens } from './cardText'
import { STYLES, styleById } from './registry'
import { buildDomeAudience } from './concert/scene'

describe('lyric style selection', () => {
  afterEach(() => {
    useStore.setState({ settings: DEFAULT_SETTINGS })
    useStore.persist.clearStorage()
  })

  it('gives every style its own id and a font, and binds default keys that can be chosen', () => {
    const ids = STYLES.map((s) => s.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(Object.keys(STYLE_FONT).sort()).toEqual([...ids].sort())
    const bound = Object.entries(DEFAULT_SETTINGS.styleKeys)
    expect(ids).toEqual(expect.arrayContaining(bound.map(([id]) => id)))
    expect(STYLE_KEYS).toEqual(expect.arrayContaining(bound.map(([, key]) => key)))
    expect(new Set(bound.map(([, key]) => key)).size).toBe(bound.length)
  })

  it('restores custom shortcuts including cleared defaults and drops collisions', async () => {
    useStore.getState().setSetting('styleKeys', { live: '4', livehouse: '1', cd: 'C', prism: '4', apple: 'F' })
    await useStore.persist.rehydrate()
    expect(useStore.getState().settings.styleKeys).toEqual({ live: '4', livehouse: '1', cd: 'C' })
    useStore.getState().setSetting('styleKeys', {})
    await useStore.persist.rehydrate()
    expect(useStore.getState().settings.styleKeys).toEqual({})
  })

  it.each([
    ['live', 'live'],
    ['livehouse', 'livehouse'],
    ['neon', 'tide'],
    ['zen', 'bloom'],
    ['lab', 'prism'],
    ['station', 'prism'],
    ['prism', 'prism'],
    ['vinyl', 'vinyl'],
    ['cd', 'cd'],
    ['tape', 'tape'],
  ])('restores %s without losing listener preferences', async (style, next) => {
    const prefs = { fontScale: 1.4, showRoman: false, offsets: { song: -135 }, accent: '#abc123' }
    localStorage.setItem(
      'lumina-settings',
      JSON.stringify({
        state: { settings: { ...prefs, style, labMode: 'liquid' } },
        version: 0,
      }),
    )
    await useStore.persist.rehydrate()
    const { settings } = useStore.getState()
    expect(settings).toEqual({ ...DEFAULT_SETTINGS, ...prefs, style: next })
    expect(styleById(settings.style).id).toBe(next)
  })
})

describe('prism 3D geometry and optical playhead math', () => {
  it('wraps the concave lyric ribbon forward at the wings with inward-facing normals', () => {
    const left = arcPointOnRibbon(0, 0.5, ARC_RADIUS, ARC_SPAN, 2.5)
    const center = arcPointOnRibbon(0.5, 0.5, ARC_RADIUS, ARC_SPAN, 2.5)
    const right = arcPointOnRibbon(1, 0.5, ARC_RADIUS, ARC_SPAN, 2.5)

    expect(left.x).toBeLessThan(0)
    expect(center.x).toBeCloseTo(0, 6)
    expect(right.x).toBeGreaterThan(0)
    expect(right.x).toBeCloseTo(-left.x, 6)
    // Concave wrap: wings step forward (+Z) relative to center apex
    expect(left.z).toBeGreaterThan(center.z)
    expect(right.z).toBeCloseTo(left.z, 6)
    // Surface normals tilt inward toward the listener axis (x = 0, +Z)
    expect(left.nx).toBeGreaterThan(0)
    expect(right.nx).toBeLessThan(0)
    expect(center.nz).toBeCloseTo(1, 6)

    const ribbonGeo = createArcRibbonGeometry(ARC_RADIUS, ARC_SPAN, 2.5, 16, 2)
    expect(ribbonGeo.getAttribute('position').count).toBe(17 * 3)
    expect(ribbonGeo.getIndex()!.count).toBe(16 * 2 * 6)
    ribbonGeo.dispose()
  })

  it('constructs outward-facing flat crystal facets with barycentric ridge attributes', () => {
    const geo = createCrystalGeometry(0.9, 1.3, 8)
    const pos = geo.getAttribute('position')
    const norm = geo.getAttribute('normal')
    const bary = geo.getAttribute('aBary')

    expect(pos.count).toBe(8 * 6 * 3)
    expect(norm.count).toBe(pos.count)
    expect(bary.count).toBe(pos.count)

    for (let t = 0; t < pos.count; t += 3) {
      const mx = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3
      const my = (pos.getY(t) + pos.getY(t + 1) + pos.getY(t + 2)) / 3
      const mz = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3
      const dot = mx * norm.getX(t) + my * norm.getY(t) + mz * norm.getZ(t)
      expect(dot).toBeGreaterThan(0)
      expect(bary.getX(t) + bary.getY(t + 1) + bary.getZ(t + 2)).toBe(3)
    }
    geo.dispose()
  })

  it('projects floor points identically between main and mirrored cameras', () => {
    const camPos = new THREE.Vector3(2.4, 1.6, 11.2)
    const lookPos = new THREE.Vector3(0, -0.1, -0.4)
    const mirrored = computeMirroredCameraPose(camPos, lookPos, FLOOR_Y)

    expect(mirrored.pos.y + camPos.y).toBeCloseTo(2 * FLOOR_Y, 6)
    expect(mirrored.look.y + lookPos.y).toBeCloseTo(2 * FLOOR_Y, 6)
    // Any point Q on y = FLOOR_Y is equidistant from camPos and mirrored.pos
    const q = new THREE.Vector3(-1.7, FLOOR_Y, 2.3)
    expect(q.distanceTo(camPos)).toBeCloseTo(q.distanceTo(mirrored.pos), 6)
  })

  it('tracks word-timed and line-timed leading edges while preserving pangu token indices', () => {
    const words = [
      { text: '夜', start: 1, end: 2 },
      { text: 'Echo', start: 2, end: 4 },
      { text: '光', start: 4, end: 5 },
    ]
    const tokens = formatLyricTokens(words, true)
    expect(tokens).toHaveLength(words.length)
    expect(tokens[0]).toBe('夜\u2009')
    expect(tokens[1]).toBe('Echo\u2009')
    expect(tokens[2]).toBe('光')

    const boxes = [
      { x: 200, y: 240, w: 100, text: '夜', wordIndex: 0 },
      { x: 320, y: 240, w: 200, text: 'Echo', wordIndex: 1 },
      { x: 540, y: 240, w: 100, text: '光', wordIndex: 2 },
    ]
    const before = computeLeadUV(boxes, words, 0.5, 1, 5, true, 1000, 400, 80)
    expect(before.locked).toBe(false)
    expect(before.u).toBeCloseTo(0.2, 5)

    const mid = computeLeadUV(boxes, words, 3.0, 1, 5, true, 1000, 400, 80)
    expect(mid.locked).toBe(true)
    // Halfway through 'Echo' (x=320, w=200 => px=420 => u=0.42)
    expect(mid.u).toBeCloseTo(0.42, 5)

    const lineTimed = computeLeadUV(boxes, words, 3.0, 1, 5, false, 1000, 400, 80)
    expect(lineTimed.locked).toBe(true)
    expect(lineTimed.lineProg).toBeCloseTo(0.5, 5)
  })
})

describe('concert dome and livehouse audience geometry', () => {
  it('keeps dome arena fans and penlights clear of the runway and circular B-stage while populating upper tiers', () => {
    const atlas = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)
    const tiers = [
      { r0: 25.4, r1: 29.0, h: 4.5, y: 5.95, span: 4.12 },
      { r0: 28.1, r1: 31.8, h: 4.5, y: 10.65, span: 4.18 },
      { r0: 30.9, r1: 34.8, h: 4.5, y: 15.35, span: 4.24 },
    ]
    const { crowdMesh, penlightMesh } = buildDomeAudience(atlas, tiers, 11, false)
    const crowdPos = crowdMesh.geometry.getAttribute('position')
    const penPos = penlightMesh.geometry.getAttribute('position')

    expect(crowdPos.count).toBeGreaterThan(8000)
    expect(penPos.count).toBeGreaterThan(12000)

    // Every arena crowd quad center must stay outside the thrust runway and B-stage security moat.
    for (let i = 0; i < crowdPos.count; i += 4) {
      const cx = (crowdPos.getX(i) + crowdPos.getX(i + 1)) * 0.5
      const cz = crowdPos.getZ(i)
      if (cz < 12.15) expect(Math.abs(cx)).toBeGreaterThanOrEqual(2.5)
      expect(Math.hypot(cx, cz - 15)).toBeGreaterThanOrEqual(4.35)
    }

    // Verify 3D penlights populate both the arena floor and all three banked stadium tiers.
    let floorSticks = 0
    let upperSticks = 0
    for (let i = 0; i < penPos.count; i++) {
      const py = penPos.getY(i)
      if (py < 4.8) floorSticks++
      else if (py > 13.0) upperSticks++
    }
    expect(floorSticks).toBeGreaterThan(3000)
    expect(upperSticks).toBeGreaterThan(2000)

    crowdMesh.geometry.dispose()
    crowdMesh.material.dispose()
    penlightMesh.geometry.dispose()
    penlightMesh.material.dispose()
    atlas.dispose()
  })
})
