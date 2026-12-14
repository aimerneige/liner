// Paint the emissive and architectural surfaces once; camera, lights and crowd move in world space.
export type Paint = CanvasRenderingContext2D

export function surface(width: number, height: number, paint: (g: Paint) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  paint(canvas.getContext('2d')!)
  return canvas
}

export function randomSequence(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
}

export function glow(g: Paint, x: number, y: number, w: number, h: number, color: string) {
  g.save()
  g.translate(x, y)
  g.scale(w, h)
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, 1)
  grad.addColorStop(0, color)
  grad.addColorStop(1, 'transparent')
  g.fillStyle = grad
  g.fillRect(-1, -1, 2, 2)
  g.restore()
}

export function flare() {
  return surface(256, 256, g => {
    g.globalCompositeOperation = 'lighter'
    glow(g, 128, 128, 124, 124, '#ffffff42')
    glow(g, 128, 128, 52, 52, '#ffffff9e')
    glow(g, 128, 128, 124, 2.6, '#ffffff96')
    glow(g, 128, 128, 2.2, 68, '#ffffff52')
    glow(g, 128, 128, 15, 15, '#fff')
    glow(g, 128, 128, 7, 7, '#fff')
  })
}

export function beam() {
  return surface(256, 512, g => {
    const random = randomSequence(217)
    // Build soft ray filaments confined strictly inside the cone so quad edges never clip harshly.
    for (let i = 0; i < 72; i++) {
      const spread = (random() - 0.5) * 1.65
      const halfW = 18 + random() * 34
      const endX = 128 + spread * 72
      const fade = g.createLinearGradient(0, 0, 0, 512)
      const peak = 0.032 + random() * 0.03
      fade.addColorStop(0, `rgba(255,255,255,${(peak * 2.2).toFixed(3)})`)
      fade.addColorStop(0.14, `rgba(255,255,255,${(peak * 1.35).toFixed(3)})`)
      fade.addColorStop(0.58, `rgba(255,255,255,${(peak * 0.48).toFixed(3)})`)
      fade.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = fade
      g.beginPath()
      g.moveTo(123, 0)
      g.lineTo(133, 0)
      g.lineTo(Math.min(252, endX + halfW), 512)
      g.lineTo(Math.max(4, endX - halfW), 512)
      g.closePath()
      g.fill()
    }
    // Horizontal Gaussian mask so left/right borders always feather cleanly to zero alpha.
    g.globalCompositeOperation = 'destination-in'
    const mask = g.createLinearGradient(0, 0, 256, 0)
    mask.addColorStop(0, 'rgba(0,0,0,0)')
    mask.addColorStop(0.14, 'rgba(0,0,0,0.75)')
    mask.addColorStop(0.5, 'rgba(0,0,0,1)')
    mask.addColorStop(0.86, 'rgba(0,0,0,0.75)')
    mask.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = mask
    g.fillRect(0, 0, 256, 512)
  })
}

export function videoWall() {
  return surface(1536, 640, g => {
    const random = randomSequence(25)
    const bg = g.createLinearGradient(0, 0, 0, 640)
    bg.addColorStop(0, '#04061a')
    bg.addColorStop(0.55, '#070a26')
    bg.addColorStop(1, '#101445')
    g.fillStyle = bg
    g.fillRect(0, 0, 1536, 640)

    g.globalCompositeOperation = 'lighter'
    glow(g, 768, 600, 980, 310, '#2c34aa95')
    glow(g, 240, 470, 420, 250, '#1e58e855')
    glow(g, 1296, 470, 420, 250, '#7c2ce855')
    for (let i = 0; i < 620; i++) {
      const x = random() * 1536
      const wave = 530 - 155 * Math.cos((x - 768) / 290)
      const y = wave + (random() - 0.5) * 190
      glow(g, x, y, 40 + random() * 210, 12 + random() * 54, i % 3 ? '#184df012' : '#a834ff20')
    }
    for (let i = 0; i < 2200; i++) {
      const x = random() * 1536
      const y = random() * 640
      // Keep central lyric reading zone calmer and darker for crisp legibility.
      const cx = (x - 768) / 480
      const cy = (y - 290) / 180
      const centerCalm = cx * cx + cy * cy < 1 ? 0.42 : 1
      const r = random() ** 4 * 2.8 * centerCalm
      if (r < 0.35) continue
      g.fillStyle = '#a8d4ff88'
      g.fillRect(x, y, r, r)
      if (r > 2.2) glow(g, x, y, 8, 8, '#8ecbff70')
    }

    // Subtle LED cabinet grid & scanlines + dark structural bezel frame.
    g.globalCompositeOperation = 'source-over'
    g.fillStyle = '#01031838'
    for (let y = 0; y < 640; y += 4) g.fillRect(0, y, 1536, 1)
    g.fillStyle = '#01031824'
    for (let x = 0; x < 1536; x += 96) g.fillRect(x, 0, 1, 640)

    g.fillStyle = '#0a0d26'
    g.fillRect(0, 0, 1536, 8)
    g.fillRect(0, 632, 1536, 8)
    g.fillRect(0, 0, 10, 640)
    g.fillRect(1526, 0, 10, 640)
    g.fillStyle = '#6da6ff88'
    g.fillRect(10, 8, 1516, 2)
    g.fillRect(10, 630, 1516, 2)
  })
}

/**
 * Architectural stadium bowl texture: stepped concrete seating rows, radial
 * stair aisles with step-lights, recessed vomitory tunnels, and dark seated
 * crowd silhouettes. Actual glowing penlights are rendered in 3D world space.
 */
export function stands() {
  return surface(2048, 512, g => {
    const random = randomSequence(31)
    const base = g.createLinearGradient(0, 0, 0, 448)
    base.addColorStop(0, '#060819')
    base.addColorStop(0.55, '#0b0e29')
    base.addColorStop(1, '#13183d')
    g.fillStyle = base
    g.fillRect(0, 0, 2048, 512)

    // Soft ambient stage bounce across the bowl.
    g.globalCompositeOperation = 'lighter'
    glow(g, 1024, 340, 1100, 280, '#2a246866')
    glow(g, 512, 300, 560, 220, '#1b388444')
    glow(g, 1536, 300, 560, 220, '#3a1e7844')
    g.globalCompositeOperation = 'source-over'

    const rows = 18
    const rowTop = 18
    const rowStep = 22.5
    const sectionW = 256 // 8 sections per 2048px repeat

    // Stepped concrete risers & dark seated crowd heads along each row.
    for (let r = 0; r < rows; r++) {
      const y = rowTop + r * rowStep
      const depth = r / (rows - 1)
      g.fillStyle = `rgba(26, 35, 82, ${(0.22 + depth * 0.24).toFixed(3)})`
      g.fillRect(0, y + rowStep - 3, 2048, 2)
      g.fillStyle = `rgba(5, 7, 22, ${(0.62 - depth * 0.12).toFixed(3)})`
      g.fillRect(0, y + rowStep - 1, 2048, 3)

      // Seated crowd head-and-shoulder silhouettes along the tier.
      const stepX = 7.5
      for (let x = 3; x < 2048; x += stepX) {
        const inSection = x % sectionW
        if (inSection < 18 || inSection > sectionW - 8) continue
        // Vomitory tunnel opening midway up every other section.
        const secIdx = Math.floor(x / sectionW)
        if (secIdx % 2 === 1 && r >= 8 && r <= 13 && inSection > 106 && inSection < 158) continue
        if (random() < 0.07) continue
        const jx = x + (random() - 0.5) * 2.4
        const jy = y + 8 + (random() - 0.5) * 2.2
        const hr = 2.7 + depth * 1.1 + random() * 0.7
        // Subtle blue-violet stage rim on hair tops.
        g.fillStyle = r % 2 ? '#3e54a855' : '#6546b04d'
        g.beginPath()
        g.arc(jx, jy - 0.9, hr, Math.PI, 0)
        g.fill()
        // Dark head + shoulders silhouette.
        g.fillStyle = '#060718'
        g.beginPath()
        g.arc(jx, jy, hr, 0, Math.PI * 2)
        g.ellipse(jx, jy + hr * 1.85, hr * 1.85, hr * 1.15, 0, Math.PI, 0)
        g.fill()
      }
    }

    // Radial stair aisles & step-marker LEDs.
    for (let s = 0; s < 8; s++) {
      const ax = s * sectionW
      g.fillStyle = '#07091b'
      g.fillRect(ax, 12, 16, 412)
      g.fillStyle = '#1d275488'
      for (let r = 0; r < rows; r++) {
        const sy = rowTop + r * rowStep + 14
        g.fillRect(ax + 2, sy, 12, 2)
        g.fillStyle = '#7ec8ff99'
        g.fillRect(ax + 2, sy, 2, 2)
        g.fillRect(ax + 12, sy, 2, 2)
        g.fillStyle = '#1d275488'
      }
      // Vomitory tunnel portals on odd sections (dark recessed concourse openings).
      if (s % 2 === 1) {
        const vx = ax + 108
        const vy = rowTop + 9 * rowStep + 2
        const vw = 44
        const vh = 5 * rowStep
        g.fillStyle = '#03040e'
        g.beginPath()
        g.roundRect(vx, vy, vw, vh, [8, 8, 0, 0])
        g.fill()
        const portalGlow = g.createLinearGradient(0, vy, 0, vy + vh)
        portalGlow.addColorStop(0, '#040614')
        portalGlow.addColorStop(0.65, '#121c4888')
        portalGlow.addColorStop(1, '#23367a99')
        g.fillStyle = portalGlow
        g.fillRect(vx + 5, vy + 10, vw - 10, vh - 10)
      }
    }

    // Balcony structural concrete fascia & continuous LED ribbon board at bottom.
    g.fillStyle = '#0a0d26'
    g.fillRect(0, 424, 2048, 88)
    g.fillStyle = '#1c2659'
    g.fillRect(0, 424, 2048, 4)

    const ribbon = g.createLinearGradient(0, 0, 2048, 0)
    for (const [p, col] of [
      [0, '#4478ff'],
      [0.25, '#5ad6ff'],
      [0.5, '#8a5cff'],
      [0.75, '#5ad6ff'],
      [1, '#4478ff'],
    ] as const) {
      ribbon.addColorStop(p, col)
    }
    g.fillStyle = ribbon
    g.fillRect(0, 438, 2048, 18)
    g.fillStyle = '#dff6ff'
    g.fillRect(0, 444, 2048, 5)
    // Ribbon LED vertical module dividers & under-balcony soffit lights.
    g.fillStyle = '#090c2466'
    for (let x = 0; x < 2048; x += 32) g.fillRect(x, 438, 2, 18)
    g.fillStyle = '#050716'
    g.fillRect(0, 466, 2048, 46)
    g.fillStyle = '#7cb8ff99'
    for (let x = 16; x < 2048; x += 64) g.fillRect(x, 482, 14, 4)
  })
}

export function truss() {
  return surface(512, 96, g => {
    g.strokeStyle = '#25283d'
    g.lineWidth = 6
    g.beginPath()
    for (let i = 0; i < 512; i += 64) {
      g.moveTo(i, 12)
      g.lineTo(i + 64, 84)
      g.moveTo(i, 84)
      g.lineTo(i + 64, 12)
      g.moveTo(i, 10)
      g.lineTo(i, 86)
    }
    g.stroke()

    g.strokeStyle = '#737996'
    g.lineWidth = 2.4
    g.beginPath()
    for (let i = 0; i < 512; i += 64) {
      g.moveTo(i, 12)
      g.lineTo(i + 64, 84)
      g.moveTo(i + 64, 12)
      g.lineTo(i, 84)
    }
    g.stroke()

    for (const y of [0, 80]) {
      const chord = g.createLinearGradient(0, y, 0, y + 16)
      chord.addColorStop(0, '#121324')
      chord.addColorStop(0.45, '#9ea4be')
      chord.addColorStop(0.75, '#464a63')
      chord.addColorStop(1, '#090a16')
      g.fillStyle = chord
      g.fillRect(0, y, 512, 16)
    }
  })
}

/** Glossy circular B-stage top deck with concentric luminous rings and star segments. */
export function bStageDeck() {
  return surface(512, 512, g => {
    const cx = 256, cy = 256
    const grad = g.createRadialGradient(cx, cy, 8, cx, cy, 254)
    grad.addColorStop(0, '#2a2b78')
    grad.addColorStop(0.45, '#191a52')
    grad.addColorStop(0.78, '#10123b')
    grad.addColorStop(0.94, '#243a8a')
    grad.addColorStop(1, '#8ce6ff')
    g.fillStyle = grad
    g.beginPath()
    g.arc(cx, cy, 254, 0, Math.PI * 2)
    g.fill()

    // Radial glass tile seams.
    g.strokeStyle = '#7cc8ff28'
    g.lineWidth = 1.5
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8
      g.beginPath()
      g.moveTo(cx + Math.cos(a) * 44, cy + Math.sin(a) * 44)
      g.lineTo(cx + Math.cos(a) * 244, cy + Math.sin(a) * 244)
      g.stroke()
    }
    // Concentric illuminated inlay rings.
    for (const [r, w, col] of [
      [238, 5, '#9eeaffcc'],
      [182, 4, '#7d92ffaa'],
      [112, 3, '#6ee2ff88'],
      [44, 3, '#b8efffbb'],
    ] as const) {
      g.strokeStyle = col
      g.lineWidth = w
      g.beginPath()
      g.arc(cx, cy, r, 0, Math.PI * 2)
      g.stroke()
    }
    g.globalCompositeOperation = 'lighter'
    glow(g, cx, cy - 36, 170, 110, '#6298ff38')
  })
}

/** Line-array concert PA speaker hang texture for Dome & Livehouse stage wings. */
export function lineArray(warm = false) {
  return surface(160, 512, g => {
    const boxes = 9
    const top = 18
    const boxH = 51
    // Rigging bumper frame & steel chains at top.
    g.fillStyle = warm ? '#1c1012' : '#12152b'
    g.fillRect(14, 4, 132, 12)
    g.fillStyle = warm ? '#8b5a3c' : '#6573a8'
    g.fillRect(18, 8, 124, 3)

    for (let i = 0; i < boxes; i++) {
      const y = top + i * (boxH + 3)
      const curveInset = Math.max(0, i - 4) * 3.2
      const w = 132 - curveInset * 1.4
      const x = (160 - w) / 2 + curveInset * 0.25
      const h = boxH - Math.max(0, i - 5) * 2

      g.fillStyle = warm ? '#120a0d' : '#0a0c1d'
      g.fillRect(x, y, w, h)
      // Speaker grille mesh gradient.
      const grille = g.createLinearGradient(x, y, x + w, y)
      grille.addColorStop(0, warm ? '#291618' : '#181e3f')
      grille.addColorStop(0.5, warm ? '#1a0e11' : '#10142c')
      grille.addColorStop(1, warm ? '#381d1c' : '#252f5e')
      g.fillStyle = grille
      g.fillRect(x + 5, y + 4, w - 10, h - 8)

      // Dual driver waveguides & metallic side rigging bars.
      g.fillStyle = warm ? '#090507' : '#050713'
      g.fillRect(x + w * 0.46, y + 6, w * 0.08, h - 12)
      g.fillStyle = warm ? '#a85d34aa' : '#6e8cff99'
      g.fillRect(x + 1, y + 3, 3, h - 6)
      g.fillRect(x + w - 4, y + 3, 3, h - 6)
    }
  })
}

/**
 * 4-tile horizontal atlas of dark rim-lit arena fan silhouettes (head, hair,
 * sloped shoulders and raised arm) so the Dome arena floor is filled with real
 * concertgoers holding the 3D penlights rather than floating sticks in a void.
 */
export function domeCrowdAtlas() {
  return surface(512, 160, g => {
    const tiles = 4
    const tw = 512 / tiles
    for (let i = 0; i < tiles; i++) {
      const cx = i * tw + tw * 0.5
      const armSide = i % 2 === 0 ? 1 : -1
      const dualArm = i === 3
      const headY = 74 + (i % 2) * 4
      const headR = 17 + (i === 1 ? 1.5 : 0)

      const drawBody = (ox: number, oy: number, color: string) => {
        g.fillStyle = color
        g.strokeStyle = color
        g.lineCap = 'round'
        g.lineJoin = 'round'

        // Sloped shoulders & upper torso.
        g.beginPath()
        g.moveTo(cx - 40 + ox, 160)
        g.quadraticCurveTo(cx - 39 + ox, 112 + oy, cx - 26 + ox, 102 + oy)
        g.quadraticCurveTo(cx - 12 + ox, 95 + oy, cx - 7 + ox, 88 + oy)
        g.lineTo(cx + 7 + ox, 88 + oy)
        g.quadraticCurveTo(cx + 12 + ox, 95 + oy, cx + 26 + ox, 102 + oy)
        g.quadraticCurveTo(cx + 39 + ox, 112 + oy, cx + 40 + ox, 160)
        g.closePath()
        g.fill()

        // Head & varied hair contour.
        g.beginPath()
        g.ellipse(cx + ox, headY + oy, headR, headR * 1.12, (i - 1.5) * 0.05, 0, Math.PI * 2)
        g.fill()
        if (i === 0 || i === 2) {
          // Layered hair / cap brim silhouette detail.
          g.beginPath()
          g.ellipse(cx + ox + (i === 2 ? 4 : -2), headY - 3 + oy, headR * 1.08, headR * 0.92, i === 2 ? 0.2 : -0.15, Math.PI * 0.95, Math.PI * 2.05)
          g.fill()
        } else if (i === 1) {
          // Ponytail / bun tuft.
          g.beginPath()
          g.ellipse(cx - 12 + ox, headY - 8 + oy, 8, 11, -0.35, 0, Math.PI * 2)
          g.fill()
        }

        // Raised arm(s) reaching up to grip the penlight handle.
        const sides = dualArm ? [-1, 1] : [armSide]
        for (const s of sides) {
          const sx = cx + s * 25 + ox
          const sy = 106 + oy
          const ex = cx + s * 31 + ox
          const ey = 72 + oy
          const wx = cx + s * 24 + ox
          const wy = 34 + oy
          g.beginPath()
          g.moveTo(sx - s * 6, sy + 4)
          g.quadraticCurveTo(ex - s * 5, ey, wx - s * 3.5, wy)
          g.arc(wx, wy - 2, 5.2, Math.PI, 0, s < 0)
          g.quadraticCurveTo(ex + s * 5.5, ey + 2, sx + s * 6.5, sy + 8)
          g.closePath()
          g.fill()
        }
      }

      // Stage-facing blue/violet rim highlight, then deep indigo-black silhouette core.
      drawBody(0, -3.2, i % 2 ? '#6e92ffdd' : '#9c78ffdd')
      drawBody(0, 0, '#050617')
    }
  })
}
