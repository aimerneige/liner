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
  formatLyricTokens,
} from './prismMath'
import { STYLES, styleById } from './registry'

describe('lyric style selection', () => {
  afterEach(() => {
    useStore.setState({ settings: DEFAULT_SETTINGS })
    useStore.persist.clearStorage()
  })

  it('binds only the first three themes and keeps player shortcuts available', () => {
    expect(DEFAULT_SETTINGS.styleKeys).toEqual({ apple: '1', ktv: '2', spotify: '3' })
    expect(STYLE_KEYS.join('')).not.toMatch(/[BFHLMPSTY]/)
    expect(STYLES.map(s => s.id)).toContain('livehouse')
    expect(new Set(STYLES.map((s) => s.id)).size).toBe(STYLES.length)
    for (const style of STYLES) expect(STYLE_FONT[style.id]).toBeDefined()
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
