import * as THREE from 'three'
import { clamp01, lineProgress, wordProgress } from '../core/hooks'
import { isCJK } from '../core/text'
import type { Word } from '../core/types'

export const FLOOR_Y = -2.35
export const ARC_RADIUS = 13.8
export const ARC_SPAN = 0.66 // ~37.8° concave wraparound
export const CRYSTAL_BASE = { x: 0, y: 2.08, z: -1.55 } as const

export interface RibbonSample {
  x: number
  y: number
  z: number
  nx: number
  ny: number
  nz: number
}

export interface WordBox {
  x: number
  y: number
  w: number
  text: string
  wordIndex: number
}

export interface LeadPoint {
  /** Normalized horizontal texture coordinate 0..1 */
  u: number
  /** Normalized vertical texture coordinate 0..1 (bottom=0, top=1) */
  v: number
  /** Overall line progress 0..1 */
  lineProg: number
  /** True while the laser should lock onto the singing edge */
  locked: boolean
}

/**
 * Maps normalized UV (u in 0..1 left-to-right, v in 0..1 bottom-to-top) onto a
 * concave cylindrical holographic ribbon whose apex is at local z = 0 and whose
 * left/right wings gently wrap forward (+Z) around the listener.
 */
export function arcPointOnRibbon(
  u: number,
  v: number,
  radius = ARC_RADIUS,
  arcSpan = ARC_SPAN,
  height = 2.6,
): RibbonSample {
  const theta = (u - 0.5) * arcSpan
  const sinT = Math.sin(theta)
  const cosT = Math.cos(theta)
  return {
    x: radius * sinT,
    y: (v - 0.5) * height,
    z: radius * (1 - cosT),
    nx: -sinT,
    ny: 0,
    nz: cosT,
  }
}

/** Builds an indexed concave cylindrical ribbon mesh facing +Z (inward toward the listener). */
export function createArcRibbonGeometry(
  radius = ARC_RADIUS,
  arcSpan = ARC_SPAN,
  height = 2.6,
  segU = 40,
  segV = 4,
): THREE.BufferGeometry {
  const cols = segU + 1
  const rows = segV + 1
  const count = cols * rows
  const positions = new Float32Array(count * 3)
  const normals = new Float32Array(count * 3)
  const uvs = new Float32Array(count * 2)

  let ptr = 0
  let uvPtr = 0
  for (let iy = 0; iy <= segV; iy++) {
    const v = iy / segV
    for (let ix = 0; ix <= segU; ix++) {
      const u = ix / segU
      const s = arcPointOnRibbon(u, v, radius, arcSpan, height)
      positions[ptr] = s.x
      positions[ptr + 1] = s.y
      positions[ptr + 2] = s.z
      normals[ptr] = s.nx
      normals[ptr + 1] = s.ny
      normals[ptr + 2] = s.nz
      ptr += 3
      uvs[uvPtr++] = u
      uvs[uvPtr++] = v
    }
  }

  const indices: number[] = []
  for (let iy = 0; iy < segV; iy++) {
    for (let ix = 0; ix < segU; ix++) {
      const a = iy * cols + ix
      const b = a + 1
      const c = a + cols
      const d = c + 1
      // Front-facing (+Z) counter-clockwise winding
      indices.push(a, b, c, b, d, c)
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  geo.computeBoundingSphere()
  return geo
}

/**
 * Builds a non-indexed faceted quartz double-crown crystal geometry with flat
 * facet normals and per-vertex barycentric coordinates (`aBary`) so shaders can
 * draw anti-aliased iridescent crystal ridges without extra draw calls.
 */
export function createCrystalGeometry(radius = 0.88, halfHeight = 1.24, sides = 8): THREE.BufferGeometry {
  const apexTop = new THREE.Vector3(0, halfHeight, 0)
  const apexBot = new THREE.Vector3(0, -halfHeight, 0)
  const upper: THREE.Vector3[] = []
  const waistUpper: THREE.Vector3[] = []
  const waistLower: THREE.Vector3[] = []

  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * Math.PI * 2
    const aHalf = ((i + 0.5) / sides) * Math.PI * 2
    upper.push(new THREE.Vector3(Math.cos(a0) * radius * 0.62, halfHeight * 0.48, Math.sin(a0) * radius * 0.62))
    waistUpper.push(new THREE.Vector3(Math.cos(a0) * radius, halfHeight * 0.12, Math.sin(a0) * radius))
    waistLower.push(new THREE.Vector3(Math.cos(aHalf) * radius * 0.94, -halfHeight * 0.18, Math.sin(aHalf) * radius * 0.94))
  }

  const tris: [THREE.Vector3, THREE.Vector3, THREE.Vector3][] = []
  for (let i = 0; i < sides; i++) {
    const next = (i + 1) % sides
    const prev = (i + sides - 1) % sides
    // Top crown triangles (CCW from outside looking in)
    tris.push([apexTop, upper[next], upper[i]])
    // Upper shoulder trapezoids split into two crisp facets
    tris.push([upper[i], upper[next], waistUpper[i]])
    tris.push([upper[next], waistUpper[next], waistUpper[i]])
    // Staggered girdle diamond facets connecting upper waist to half-stepped lower waist
    tris.push([waistUpper[i], waistUpper[next], waistLower[i]])
    tris.push([waistUpper[i], waistLower[i], waistLower[prev]])
    // Lower pavilion facets converging to bottom laser apex
    tris.push([waistLower[i], waistLower[next], apexBot])
  }

  const count = tris.length * 3
  const pos = new Float32Array(count * 3)
  const norm = new Float32Array(count * 3)
  const bary = new Float32Array(count * 3)
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  const fn = new THREE.Vector3()

  for (let t = 0; t < tris.length; t++) {
    const [a, b, c] = tris[t]
    ab.subVectors(b, a)
    ac.subVectors(c, a)
    fn.crossVectors(ab, ac).normalize()
    // Ensure every facet normal points strictly outward from origin
    const midX = (a.x + b.x + c.x) / 3
    const midY = (a.y + b.y + c.y) / 3
    const midZ = (a.z + b.z + c.z) / 3
    const flip = fn.x * midX + fn.y * midY + fn.z * midZ < 0
    const v0 = a
    const v1 = flip ? c : b
    const v2 = flip ? b : c
    if (flip) fn.negate()

    const verts = [v0, v1, v2]
    for (let k = 0; k < 3; k++) {
      const idx = (t * 3 + k) * 3
      pos[idx] = verts[k].x
      pos[idx + 1] = verts[k].y
      pos[idx + 2] = verts[k].z
      norm[idx] = fn.x
      norm[idx + 1] = fn.y
      norm[idx + 2] = fn.z
      bary[idx] = k === 0 ? 1 : 0
      bary[idx + 1] = k === 1 ? 1 : 0
      bary[idx + 2] = k === 2 ? 1 : 0
    }
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(norm, 3))
  geo.setAttribute('aBary', new THREE.BufferAttribute(bary, 3))
  geo.computeBoundingSphere()
  return geo
}

/** Reflects a camera and its target across the horizontal plane y = floorY. */
export function computeMirroredCameraPose(
  camPos: THREE.Vector3,
  lookPos: THREE.Vector3,
  floorY = FLOOR_Y,
): { pos: THREE.Vector3; look: THREE.Vector3 } {
  return {
    pos: new THREE.Vector3(camPos.x, 2 * floorY - camPos.y, camPos.z),
    look: new THREE.Vector3(lookPos.x, 2 * floorY - lookPos.y, lookPos.z),
  }
}

/**
 * Formats lyric words for Canvas2D measurement while preserving 1-to-1 indices
 * with `words` and optionally inserting CJK-Latin pangu hair-spaces.
 */
export function formatLyricTokens(words: Word[], pangu: boolean): string[] {
  if (!words.length) return []
  const texts = words.map((w) => (pangu ? w.text.replace(/([\u3040-\u30ff\u3400-\u9fff])([A-Za-z0-9])/g, '$1\u2009$2').replace(/([A-Za-z0-9])([\u3040-\u30ff\u3400-\u9fff])/g, '$1\u2009$2') : w.text))
  if (!pangu) return texts
  for (let i = 0; i < texts.length - 1; i++) {
    const cur = texts[i]
    const nxt = texts[i + 1]
    if (!cur || !nxt || /\s$/.test(cur) || /^\s/.test(nxt)) continue
    const lastCh = cur[cur.length - 1]
    const nextCh = nxt[0]
    const boundary =
      (isCJK(lastCh) && /[A-Za-z0-9]/.test(nextCh)) || (/[A-Za-z0-9]/.test(lastCh) && isCJK(nextCh))
    if (boundary) texts[i] += '\u2009'
  }
  return texts
}

/**
 * Computes the normalized UV point of the active singing leading edge on the
 * lyric ribbon texture so the 3D laser beam tracks syllables at native frame rate.
 */
export function computeLeadUV(
  boxes: WordBox[],
  words: Word[],
  t: number,
  lineStart: number,
  lineEnd: number,
  wordTimed: boolean,
  texW: number,
  texH: number,
  fontPx: number,
): LeadPoint {
  if (!boxes.length || !texW || !texH) {
    return { u: 0.5, v: 0.5, lineProg: 0, locked: false }
  }
  const lp = clamp01((t - lineStart) / Math.max(0.05, lineEnd - lineStart))
  if (t < lineStart - 0.06) {
    const first = boxes[0]
    return {
      u: clamp01(first.x / texW),
      v: clamp01(1 - (first.y - fontPx * 0.34) / texH),
      lineProg: 0,
      locked: false,
    }
  }

  if (wordTimed && words.length) {
    let chosen = boxes[0]
    let px = chosen.x
    let anyStarted = false
    for (const box of boxes) {
      const w = words[box.wordIndex]
      if (!w) continue
      const p = wordProgress(w, t)
      if (p > 0) {
        anyStarted = true
        chosen = box
        px = box.x + box.w * p
      }
      if (p > 0 && p < 1) break
    }
    const locked = anyStarted && t <= lineEnd + 0.35
    return {
      u: clamp01(px / texW),
      v: clamp01(1 - (chosen.y - fontPx * 0.34) / texH),
      lineProg: lp,
      locked,
    }
  }

  // Line-timed lyrics: sweep smoothly across total laid-out glyph width
  const totalW = boxes.reduce((acc, b) => acc + Math.max(1, b.w), 0)
  let rem = lp * totalW
  let chosen = boxes[boxes.length - 1]
  let px = chosen.x + chosen.w
  for (const box of boxes) {
    const bw = Math.max(1, box.w)
    if (rem <= bw) {
      chosen = box
      px = box.x + rem
      break
    }
    rem -= bw
  }
  return {
    u: clamp01(px / texW),
    v: clamp01(1 - (chosen.y - fontPx * 0.34) / texH),
    lineProg: lp,
    locked: t >= lineStart && t <= lineEnd + 0.25,
  }
}

/** Re-export lineProgress convenience for uniform stage choreography. */
export { lineProgress }
