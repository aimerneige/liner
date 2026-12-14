import { glow, randomSequence, surface, type Paint } from './textures'

export function curtains() {
  return surface(2048, 1024, g => {
    const random = randomSequence(17)
    for (let i = 0; i < 2048; i++) {
      const fold =
        Math.sin(i / 15.5) * 0.52 +
        Math.sin(i / 7.1 + 0.8) * 0.25 +
        Math.sin(i / 37) * 0.16 +
        0.1 * random() +
        0.65
      const v = Math.max(0, fold)
      g.fillStyle = `rgb(${(18 + v * 52) | 0}, ${(4 + v * 5) | 0}, ${(9 + v * 8) | 0})`
      g.fillRect(i, 0, 1, 1024)
    }
    // Vertical vignette toward ceiling rigging & stage floor.
    const shade = g.createLinearGradient(0, 0, 0, 1024)
    shade.addColorStop(0, '#070205cc')
    shade.addColorStop(0.22, 'transparent')
    shade.addColorStop(0.78, 'transparent')
    shade.addColorStop(1, '#090306dd')
    g.fillStyle = shade
    g.fillRect(0, 0, 2048, 1024)

    g.globalCompositeOperation = 'lighter'
    for (const x of [480, 1568]) glow(g, x, 380, 440, 390, '#c82e1578')
    glow(g, 1024, 670, 620, 210, '#ff621ce0')
    glow(g, 1024, 520, 860, 320, '#b8321455')
    for (let i = 0; i < 120; i++) {
      glow(g, random() * 2048, 660 - random() * 240, 90 + random() * 140, 35 + random() * 110, '#ff592314')
    }
    // Warm dust motes drifting in the stage haze.
    for (let i = 0; i < 1100; i++) {
      const r = 0.8 + random() * 1.8
      g.fillStyle = i % 3 ? '#fdb05e58' : '#ffdca870'
      g.beginPath()
      g.arc(random() * 2048, 80 + random() * 760, r, 0, Math.PI * 2)
      g.fill()
    }
  })
}

/** Polished dark stained-timber livehouse stage deck with warm backlight reflections. */
export function stageFloor() {
  return surface(1024, 512, g => {
    const random = randomSequence(93)
    const base = g.createLinearGradient(0, 0, 0, 512)
    base.addColorStop(0, '#160a0d')
    base.addColorStop(0.55, '#1f0e11')
    base.addColorStop(1, '#12080b')
    g.fillStyle = base
    g.fillRect(0, 0, 1024, 512)

    // Horizontal timber planks & woodgrain streaks.
    const planks = 22
    for (let p = 0; p < planks; p++) {
      const y = (p * 512) / planks
      const h = 512 / planks
      const tone = 16 + ((p * 7) % 11)
      g.fillStyle = `rgba(${tone + 18}, ${tone - 2}, ${tone}, 0.36)`
      g.fillRect(0, y, 1024, h - 1.5)
      g.fillStyle = '#080305aa'
      g.fillRect(0, y + h - 1.5, 1024, 1.5)
      // Staggered vertical plank butt-joints.
      for (let j = 0; j < 5; j++) {
        const jx = ((p * 173 + j * 211) % 980) + 20
        g.fillRect(jx, y, 1.5, h)
      }
    }
    for (let i = 0; i < 550; i++) {
      g.fillStyle = i % 2 ? '#44201822' : '#08030528'
      g.fillRect(random() * 1024, random() * 512, 24 + random() * 90, 1 + random() * 1.5)
    }

    // Warm stage light sheen & backline reflection pools on the timber deck.
    g.globalCompositeOperation = 'lighter'
    glow(g, 512, 95, 380, 170, '#ff6d2458')
    glow(g, 260, 140, 210, 145, '#e84e1c38')
    glow(g, 764, 140, 210, 145, '#e84e1c38')
    glow(g, 512, 330, 320, 150, '#ffa95226')

    // Subtle gaffer-tape vocal center T-mark & front brass/wood nosing.
    g.globalCompositeOperation = 'source-over'
    g.fillStyle = '#d8b48a44'
    g.fillRect(536, 378, 22, 3)
    g.fillRect(545.5, 378, 3, 14)
    g.fillStyle = '#6c3823'
    g.fillRect(0, 502, 1024, 10)
    g.fillStyle = '#cfa06b88'
    g.fillRect(0, 502, 1024, 2.5)
  })
}

/** Dark painted brick wall for intimate underground livehouse wings. */
export function clubBrick() {
  return surface(384, 768, g => {
    const random = randomSequence(59)
    g.fillStyle = '#0b0508'
    g.fillRect(0, 0, 384, 768)
    const bh = 20, bw = 54
    for (let row = 0; row < 39; row++) {
      const y = row * bh
      const offset = (row % 2) * (bw / 2)
      for (let col = -1; col < 8; col++) {
        const x = col * bw + offset
        const shade = 14 + random() * 14
        g.fillStyle = `rgb(${(shade * 1.45) | 0}, ${(shade * 0.62) | 0}, ${(shade * 0.72) | 0})`
        g.fillRect(x + 1.5, y + 1.5, bw - 3, bh - 3)
        g.fillStyle = '#4e221d26'
        g.fillRect(x + 1.5, y + 1.5, bw - 3, 2)
      }
    }
    g.globalCompositeOperation = 'lighter'
    glow(g, 192, 420, 240, 320, '#b538182e')
  })
}

export function spotlight() {
  return surface(120, 180, g => {
    // Top truss clamp & U-yoke centered at (60, 16) so rotating around top aligns with beam.
    g.fillStyle = '#191214'
    g.fillRect(48, 2, 24, 14)
    g.fillStyle = '#6b534b'
    g.fillRect(52, 5, 16, 4)

    g.strokeStyle = '#1b1315'
    g.lineWidth = 7
    g.beginPath()
    g.moveTo(22, 86)
    g.lineTo(22, 26)
    g.lineTo(98, 26)
    g.lineTo(98, 86)
    g.stroke()

    // Cylindrical PAR-64 lamp barrel with warm metallic edge sheen.
    const barrel = g.createLinearGradient(22, 0, 98, 0)
    barrel.addColorStop(0, '#140d0f')
    barrel.addColorStop(0.28, '#382624')
    barrel.addColorStop(0.62, '#221717')
    barrel.addColorStop(0.88, '#4a3129')
    barrel.addColorStop(1, '#120b0d')
    g.fillStyle = barrel
    g.beginPath()
    g.roundRect(23, 38, 74, 88, 10)
    g.fill()

    // Cooling ribs & front hood ring.
    g.fillStyle = '#0d080a'
    for (const y of [52, 64, 98]) g.fillRect(23, y, 74, 3.5)
    g.beginPath()
    g.ellipse(60, 126, 39, 22, 0, 0, Math.PI * 2)
    g.fill()

    // Incandescent Fresnel lens face.
    g.fillStyle = '#ffb861'
    g.beginPath()
    g.ellipse(60, 128, 31, 16, 0, 0, Math.PI * 2)
    g.fill()
    g.globalCompositeOperation = 'lighter'
    glow(g, 60, 128, 42, 28, '#fff4dc')
  })
}

/** Vintage tube amp head sitting atop a beveled 4x12 rock speaker cabinet. */
export function backline(variant = 0) {
  return surface(360, 520, g => {
    const oxblood = variant === 1
    // --- Top: Tube Amplifier Head (x: 24..336, y: 10..118) ---
    g.fillStyle = '#0b080a'
    g.beginPath()
    g.roundRect(24, 10, 312, 108, 9)
    g.fill()
    g.strokeStyle = oxblood ? '#8f5d46' : '#b37652'
    g.lineWidth = 2.5
    g.beginPath()
    g.roundRect(30, 16, 300, 96, 6)
    g.stroke()

    // Amp head woven grille upper vent + subtle brass Piping & brushed faceplate.
    g.fillStyle = oxblood ? '#271416' : '#1b1517'
    g.fillRect(36, 22, 288, 44)
    g.fillStyle = '#0b070970'
    for (let y = 24; y < 65; y += 4) g.fillRect(36, y, 288, 1.8)
    g.strokeStyle = oxblood ? '#b59c8488' : '#d2a26c88'
    g.lineWidth = 1.6
    g.beginPath()
    g.moveTo(46, 44)
    g.lineTo(314, 44)
    g.stroke()
    const plate = g.createLinearGradient(36, 68, 324, 104)
    plate.addColorStop(0, oxblood ? '#8d7a6c' : '#9c7248')
    plate.addColorStop(0.5, oxblood ? '#cbbba8' : '#d8ac74')
    plate.addColorStop(1, oxblood ? '#6e5e54' : '#7b5534')
    g.fillStyle = plate
    g.fillRect(36, 68, 288, 36)

    // Pilot jewel lamp, toggle switches & control knobs.
    g.fillStyle = '#ff4922'
    g.beginPath()
    g.arc(54, 86, 5.5, 0, Math.PI * 2)
    g.fill()
    glow(g, 54, 86, 14, 14, '#ff6a33aa')
    for (const sx of [74, 88]) {
      g.fillStyle = '#1b1412'
      g.fillRect(sx - 2, 79, 4, 14)
      g.fillStyle = '#eee0cc'
      g.fillRect(sx - 1.5, 78, 3, 6)
    }
    for (let i = 0; i < 9; i++) {
      const kx = 116 + i * 22
      g.fillStyle = '#140f0e'
      g.beginPath()
      g.arc(kx, 86, 6.8, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = '#e7cba4'
      g.lineWidth = 1.6
      g.beginPath()
      g.moveTo(kx, 86)
      g.lineTo(kx + Math.cos(-1.1 + i * 0.28) * 6, 86 + Math.sin(-1.1 + i * 0.28) * 6)
      g.stroke()
    }
    g.textAlign = 'center'

    // Rubber feet between head and 4x12 cabinet.
    g.fillStyle = '#070507'
    g.fillRect(48, 118, 26, 8)
    g.fillRect(286, 118, 26, 8)

    // --- Bottom: 4x12 Speaker Cabinet (x: 6..354, y: 126..514) ---
    g.fillStyle = '#0c080b'
    g.beginPath()
    g.roundRect(6, 126, 348, 388, 10)
    g.fill()

    // Warm rim highlight along cabinet top & side tolex bevel.
    g.strokeStyle = '#733e2c'
    g.lineWidth = 2
    g.beginPath()
    g.roundRect(8, 128, 344, 384, 9)
    g.stroke()

    // Inner piping frame around grille cloth.
    g.fillStyle = oxblood ? '#241215' : '#1b1516'
    g.fillRect(22, 144, 316, 352)
    g.strokeStyle = oxblood ? '#9c6248' : '#bd845c'
    g.lineWidth = 2.4
    g.strokeRect(21, 143, 318, 354)

    // Four 12-inch speaker cones visible behind the woven cloth.
    for (const cx of [105, 255]) {
      for (const cy of [236, 398]) {
        const cone = g.createRadialGradient(cx - 10, cy - 12, 8, cx, cy, 66)
        cone.addColorStop(0, '#2e2222')
        cone.addColorStop(0.32, '#1a1314')
        cone.addColorStop(0.84, '#291e1e')
        cone.addColorStop(1, '#0f0a0c')
        g.fillStyle = cone
        g.beginPath()
        g.arc(cx, cy, 66, 0, Math.PI * 2)
        g.fill()
        // Center dust cap with subtle warm catchlight.
        const cap = g.createRadialGradient(cx - 4, cy - 5, 1, cx, cy, 17)
        cap.addColorStop(0, '#473430')
        cap.addColorStop(1, '#150e10')
        g.fillStyle = cap
        g.beginPath()
        g.arc(cx, cy, 17, 0, Math.PI * 2)
        g.fill()
      }
    }

    // Woven grille cloth cross-hatch texture.
    g.fillStyle = '#0d070978'
    for (let y = 144; y < 496; y += 4) g.fillRect(22, y, 316, 1.8)
    g.fillStyle = '#4e35291c'
    for (let x = 22; x < 338; x += 4) g.fillRect(x, 144, 1.5, 352)

    // Metal corner protectors.
    g.fillStyle = '#1c1517'
    for (const [cx, cy] of [[6, 126], [332, 126], [6, 492], [332, 492]]) {
      g.fillRect(cx, cy, 22, 22)
    }

    // Classic cabinet script badge.
    g.fillStyle = '#e5bd8e'
    g.font = 'italic bold 26px Georgia, serif'
    g.fillText('Liner', 180, 184)
  })
}

export function microphone() {
  return surface(360, 576, g => {
    // Low-profile weighted tripod base resting cleanly on stage floor (highlight inset inside dark legs).
    g.lineCap = 'round'
    g.lineJoin = 'round'
    g.strokeStyle = '#120b0e'
    g.lineWidth = 10
    g.beginPath()
    g.moveTo(186, 514)
    g.lineTo(112, 566)
    g.moveTo(186, 514)
    g.lineTo(260, 566)
    g.moveTo(186, 514)
    g.lineTo(186, 568)
    g.stroke()
    g.strokeStyle = '#8b5b40'
    g.lineWidth = 2.2
    g.beginPath()
    g.moveTo(186, 515)
    g.lineTo(116, 564)
    g.moveTo(186, 515)
    g.lineTo(256, 564)
    g.stroke()

    // Neat XLR cable running smoothly beside the pole without crossing over the highlight edge.
    g.strokeStyle = '#120b0e'
    g.lineWidth = 5.5
    g.beginPath()
    g.moveTo(142, 52)
    g.quadraticCurveTo(156, 128, 177, 178)
    g.quadraticCurveTo(172, 295, 176, 392)
    g.quadraticCurveTo(164, 488, 136, 568)
    g.stroke()

    // Vertical stand shaft + clutch collar + inset specular highlight (dark border prevents mipmap fringe).
    g.fillStyle = '#130c0f'
    g.fillRect(179, 52, 14, 468)
    g.fillStyle = '#261a1d'
    g.fillRect(176, 268, 20, 36)
    g.fillRect(177, 500, 18, 20)
    g.fillStyle = '#c4875e'
    g.fillRect(188, 54, 2.6, 462)

    // Angled dynamic vocal microphone & spherical wire-mesh capsule.
    g.save()
    g.translate(186, 50)
    g.rotate(0.15)
    g.fillStyle = '#120b0e'
    g.beginPath()
    g.moveTo(-46, -9)
    g.lineTo(46, -11)
    g.lineTo(46, 11)
    g.lineTo(-46, 9)
    g.closePath()
    g.fill()
    g.fillStyle = '#271b1f'
    g.fillRect(-10, -13, 20, 26)
    g.fillStyle = '#bc8157'
    g.fillRect(-43, -6.5, 84, 2.4)

    const ball = g.createRadialGradient(58, -6, 2, 56, 0, 19)
    ball.addColorStop(0, '#87695a')
    ball.addColorStop(0.55, '#352625')
    ball.addColorStop(1, '#120c0e')
    g.fillStyle = ball
    g.beginPath()
    g.arc(56, 0, 18, 0, Math.PI * 2)
    g.fill()
    g.fillStyle = '#dca87a'
    g.fillRect(44, -12, 4, 24)
    g.restore()
  })
}

export function drums() {
  return surface(960, 540, g => {
    function oval(x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient) {
      g.fillStyle = fill
      g.beginPath()
      g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
      g.fill()
    }
    function stand(x: number, topY: number, spread = 52) {
      g.strokeStyle = '#150e11'
      g.lineWidth = 5.5
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(x, topY)
      g.lineTo(x, 516)
      g.moveTo(x - spread, 522)
      g.lineTo(x, 424)
      g.lineTo(x + spread, 522)
      g.stroke()
      g.fillStyle = '#b67d56'
      g.fillRect(x + 1, topY, 1.8, 510 - topY)
    }
    function cymbal(x: number, y: number, rx: number, ry: number, tilt: number) {
      g.save()
      g.translate(x, y)
      g.rotate(tilt)
      const bronze = g.createLinearGradient(-rx, 0, rx, 0)
      bronze.addColorStop(0, '#4e2b18')
      bronze.addColorStop(0.28, '#dda059')
      bronze.addColorStop(0.5, '#7a4523')
      bronze.addColorStop(0.76, '#f4bf78')
      bronze.addColorStop(1, '#3b1f13')
      oval(0, 0, rx, ry, bronze)
      oval(0, -5, rx * 0.28, ry * 0.95, bronze)
      oval(0, -1.5, rx, Math.max(2.2, ry * 0.26), '#ffe0a8aa')
      g.restore()
    }
    function shell(x: number, y: number, w: number, h: number, legs = false) {
      const grad = g.createLinearGradient(x - w / 2, 0, x + w / 2, 0)
      grad.addColorStop(0, '#5a221c')
      grad.addColorStop(0.16, '#2b1114')
      grad.addColorStop(0.52, '#140a0e')
      grad.addColorStop(0.84, '#361517')
      grad.addColorStop(1, '#8c3d27')
      g.fillStyle = grad
      g.fillRect(x - w / 2, y, w, h)

      // Chrome tension lugs & rods.
      for (let i = -2; i <= 2; i++) {
        const lx = x + i * w * 0.215
        g.fillStyle = '#a87d63'
        g.fillRect(lx - 2, y + 6, 4, 14)
        g.fillRect(lx - 2, y + h - 20, 4, 14)
        g.fillStyle = '#6c4b3c'
        g.fillRect(lx - 1, y + 4, 2, h - 8)
        if (legs && Math.abs(i) === 2) {
          g.fillStyle = '#171012'
          g.fillRect(lx - 2.5, y + h - 4, 5, 522 - (y + h))
          g.fillStyle = '#a87856'
          g.fillRect(lx + 0.5, y + h - 4, 1.5, 522 - (y + h))
        }
      }
      // Bottom & top chrome hoops + coated drumhead.
      oval(x, y + h, w / 2 + 2, 8.5, '#3b2622')
      oval(x, y, w / 2 + 2.5, 10.5, '#b88764')
      oval(x, y + 1, w / 2 - 4, 7.5, '#35221f')
    }

    // Hi-hat stand (far left) + crash, ride & china/crash stands.
    stand(148, 178, 46)
    cymbal(148, 214, 76, 6.5, 0.02)
    cymbal(148, 205, 76, 6.5, -0.03)

    stand(238, 102, 54)
    cymbal(238, 108, 108, 9.5, 0.13)

    stand(664, 76, 56)
    cymbal(664, 82, 118, 10.5, -0.14)

    stand(792, 152, 52)
    cymbal(792, 158, 104, 9.5, -0.17)

    // Snare stand & snare drum (left-center), floor tom (right), two rack toms.
    stand(296, 330, 44)
    shell(296, 286, 166, 74)
    shell(694, 276, 184, 164, true)
    shell(414, 166, 146, 98)
    shell(568, 178, 154, 104)

    // 22" Bass drum spurs, outer mahogany hoop, chrome rim, ebony resonant head.
    g.strokeStyle = '#181012'
    g.lineWidth = 7
    g.beginPath()
    g.moveTo(366, 448)
    g.lineTo(324, 522)
    g.moveTo(614, 448)
    g.lineTo(656, 522)
    g.stroke()

    const hoop = g.createLinearGradient(340, 260, 640, 510)
    hoop.addColorStop(0, '#96492d')
    hoop.addColorStop(0.5, '#2b1316')
    hoop.addColorStop(1, '#753522')
    oval(490, 386, 144, 144, hoop)
    oval(490, 386, 135, 135, '#c48f63')

    const head = g.createRadialGradient(470, 362, 16, 490, 386, 131)
    head.addColorStop(0, '#23181c')
    head.addColorStop(0.7, '#120c10')
    head.addColorStop(1, '#090608')
    oval(490, 386, 130, 130, head)

    // Port hole with bronze reinforcement ring.
    oval(546, 428, 25, 25, '#a9744d')
    oval(546, 428, 21, 21, '#060305')

    g.fillStyle = '#ebd4b7'
    g.font = 'italic bold 54px Georgia, serif'
    g.textAlign = 'center'
    g.fillText('Liner', 490, 396)
  })
}

type HandPose = 'horns' | 'fist' | 'open' | 'point' | 'clap'

function drawHand(g: Paint, pose: HandPose, side: number, scale: number) {
  g.save()
  g.scale(scale * side, scale)
  g.lineCap = 'round'
  g.lineJoin = 'round'

  const finger = (bx: number, by: number, tx: number, ty: number, w0: number, w1: number) => {
    const dx = tx - bx, dy = ty - by
    const len = Math.hypot(dx, dy) || 1
    const nx = (-dy / len) * 0.5, ny = (dx / len) * 0.5
    const mx = (bx + tx) * 0.5 + nx * 1.2
    const my = (by + ty) * 0.5 + ny * 1.2
    const wm = (w0 + w1) * 0.52
    g.beginPath()
    g.moveTo(bx - nx * w0, by - ny * w0)
    g.quadraticCurveTo(mx - nx * wm, my - ny * wm, tx - nx * w1, ty - ny * w1)
    g.arc(tx, ty, w1 * 0.5, Math.atan2(ty - by, tx - bx) - Math.PI / 2, Math.atan2(ty - by, tx - bx) + Math.PI / 2)
    g.quadraticCurveTo(mx + nx * wm, my + ny * wm, bx + nx * w0, by + ny * w0)
    g.closePath()
    g.fill()
  }

  // Organic tapered palm & wrist junction (origin is wrist center).
  g.beginPath()
  g.moveTo(-5.5, 3)
  g.quadraticCurveTo(-8.5, -7, -7.8, -15.5)
  g.quadraticCurveTo(0, -19.5, 7.8, -15)
  g.quadraticCurveTo(8.5, -7, 5.5, 3)
  g.closePath()
  g.fill()

  if (pose === 'horns') {
    // Folded middle/ring knuckles & thumb across palm; index & pinky raised.
    g.beginPath()
    g.arc(-1.5, -16, 3.6, 0, Math.PI * 2)
    g.arc(2.6, -15.6, 3.4, 0, Math.PI * 2)
    g.ellipse(-3.5, -11.5, 6.2, 3.8, -0.35, 0, Math.PI * 2)
    g.fill()
    finger(-5.6, -15.5, -7.4, -33.5, 4.4, 2.7)
    finger(5.8, -14.5, 8.2, -29.5, 4.0, 2.4)
  } else if (pose === 'fist') {
    // Compact clenched rock fist with rounded knuckle ridge.
    g.beginPath()
    g.roundRect(-8.4, -22, 16.8, 13, 5.5)
    g.fill()
    for (let k = -1.5; k <= 1.5; k += 1) {
      g.beginPath()
      g.arc(k * 3.8, -21.2 + Math.abs(k) * 0.6, 2.9, 0, Math.PI * 2)
      g.fill()
    }
    g.beginPath()
    g.ellipse(-3.2, -13.5, 6.8, 3.9, -0.25, 0, Math.PI * 2)
    g.fill()
  } else if (pose === 'point') {
    // Curled fingers + extended index finger pointing to the beat.
    g.beginPath()
    g.roundRect(-7.8, -20.5, 15.6, 11, 5)
    g.fill()
    finger(-4.6, -16.5, -5.2, -35.5, 4.5, 2.7)
    g.beginPath()
    g.ellipse(-2.6, -13, 6.2, 3.6, -0.3, 0, Math.PI * 2)
    g.fill()
  } else if (pose === 'clap') {
    // 3/4-angled clapping/waving hand silhouette.
    g.beginPath()
    g.ellipse(0.5, -18, 6.8, 11, -0.14, 0, Math.PI * 2)
    g.fill()
    finger(-5.2, -11, -10.5, -21.5, 4.2, 2.6)
    finger(-1.8, -21, -2.5, -33.5, 4.4, 2.7)
    finger(2.0, -21, 2.2, -34.5, 4.4, 2.7)
    finger(5.2, -19.5, 6.2, -31, 4.0, 2.4)
  } else {
    // Natural open cheering hand: thumb at ~38° + 4 curved proportional fingers.
    finger(-6.5, -9.5, -14.5, -18.5, 4.4, 2.7)
    finger(-5.4, -15.8, -8.2, -32.2, 4.2, 2.5)
    finger(-1.6, -16.8, -2.2, -35.2, 4.3, 2.6)
    finger(2.2, -16.5, 3.4, -33.0, 4.1, 2.5)
    finger(5.7, -15.0, 8.4, -27.5, 3.8, 2.3)
  }
  g.restore()
}

function drawArm(
  g: Paint,
  sx: number,
  sy: number,
  ex: number,
  ey: number,
  wx: number,
  wy: number,
  pose: HandPose,
  side: number,
  scale: number,
) {
  // Smooth tapered arm silhouette: upper arm -> elbow -> forearm -> wrist.
  const wShoulder = 10.2 * scale
  const wElbow = 7.6 * scale
  const wWrist = 5.2 * scale

  const perp = (ax: number, ay: number, bx: number, by: number) => {
    const dx = bx - ax, dy = by - ay
    const l = Math.hypot(dx, dy) || 1
    return [-dy / l, dx / l] as const
  }
  const [n1x, n1y] = perp(sx, sy, ex, ey)
  const [n2x, n2y] = perp(ex, ey, wx, wy)
  const nmx = (n1x + n2x) * 0.5, nmy = (n1y + n2y) * 0.5
  const nml = Math.hypot(nmx, nmy) || 1
  const enx = (nmx / nml) * wElbow, eny = (nmy / nml) * wElbow

  g.beginPath()
  g.moveTo(sx - n1x * wShoulder, sy - n1y * wShoulder)
  g.quadraticCurveTo(ex - enx, ey - eny, wx - n2x * wWrist, wy - n2y * wWrist)
  g.lineTo(wx + n2x * wWrist, wy + n2y * wWrist)
  g.quadraticCurveTo(ex + enx, ey + eny, sx + n1x * wShoulder, sy + n1y * wShoulder)
  g.closePath()
  g.fill()

  g.save()
  g.translate(wx, wy)
  g.rotate(Math.atan2(wy - ey, wx - ex) + Math.PI / 2)
  drawHand(g, pose, side, scale)
  g.restore()
}

export const AUDIENCE_ASPECT = 4608 / 560

/**
 * Multi-row livehouse standing crowd with 1:1 isotropic pixel proportions,
 * natural cranial hair silhouettes, warm stage-facing amber rim lighting, and
 * anatomically proportioned raised arms & rock gestures.
 */
export function audience(layer: number) {
  const W = 4608, H = 560, midX = W / 2
  return surface(W, H, g => {
    const random = randomSequence(311 + layer * 47)
    const coreColor = ['#1d0910', '#17070d', '#12050a', '#0b0307'][layer] ?? '#0b0307'
    const rimPalette = [
      [255, 186, 98],
      [242, 132, 62],
      [198, 86, 44],
      [148, 56, 32],
    ][layer] ?? [148, 56, 32]

    const poses: HandPose[] = ['horns', 'fist', 'open', 'point', 'clap']
    const spacingBase = [58, 62, 67, 74][layer] ?? 66
    const scaleBase = [0.96, 1.02, 1.09, 1.18][layer] ?? 1

    const fans: {
      x: number
      y: number
      r: number
      hair: number
      hairFlip: number
      tilt: number
      armMode: number
      armSide: number
      pose: HandPose
      pose2: HandPose
      armLift: number
      armSplay: number
    }[] = []

    for (let x = -30; x < W + 30; x += spacingBase * (0.74 + random() * 0.52)) {
      const armRoll = random()
      const armChance = [0.46, 0.34, 0.25, 0.16][layer] ?? 0.2
      fans.push({
        x: x + (random() - 0.5) * 15,
        y: 252 + random() * 58 + (layer === 3 ? 18 : 0),
        r: (23.5 + random() * 7) * scaleBase,
        hair: Math.floor(random() * 6),
        hairFlip: random() < 0.5 ? -1 : 1,
        tilt: (midX - x) / 26000 + (random() - 0.5) * 0.12,
        armMode: armRoll < armChance * 0.22 ? 2 : armRoll < armChance ? 1 : 0,
        armSide: random() < 0.5 ? -1 : 1,
        pose: poses[Math.floor(random() * poses.length)],
        pose2: poses[Math.floor(random() * poses.length)],
        armLift: 0.92 + random() * 0.32,
        armSplay: (random() - 0.45) * 0.32,
      })
    }

    const paintPerson = (f: (typeof fans)[number], ox: number, oy: number, color: string) => {
      g.fillStyle = color
      const { x, y, r, hair, hairFlip, tilt } = f
      const cx = x + ox
      const cy = y + oy
      const sw = r * 2.12
      const shY = cy + r * 1.98

      // Continuous upper torso, rounded deltoids, sloped trapezius & neck.
      g.beginPath()
      g.moveTo(cx - sw * 1.04, H)
      g.lineTo(cx - sw, shY + r * 0.95)
      g.quadraticCurveTo(cx - sw * 0.96, shY, cx - sw * 0.58, shY - r * 0.2)
      g.quadraticCurveTo(cx - r * 0.64, shY - r * 0.4, cx - r * 0.44, cy + r * 0.86)
      g.lineTo(cx + r * 0.44, cy + r * 0.86)
      g.quadraticCurveTo(cx + r * 0.64, shY - r * 0.4, cx + sw * 0.58, shY - r * 0.2)
      g.quadraticCurveTo(cx + sw * 0.96, shY, cx + sw, shY + r * 0.95)
      g.lineTo(cx + sw * 1.04, H)
      g.closePath()
      g.fill()

      // Hoodie / jacket collar contour on some fans.
      if (hair === 5) {
        g.beginPath()
        g.ellipse(cx, shY - r * 0.22, r * 0.88, r * 0.32, 0, 0, Math.PI * 2)
        g.fill()
      }

      // Natural human cranium + organic hairstyle contours (no wide mushroom brims).
      g.save()
      g.translate(cx, cy)
      g.rotate(tilt)
      g.scale(hairFlip, 1)
      g.beginPath()
      g.ellipse(0, 0, r * 0.92, r * 1.14, 0, 0, Math.PI * 2)
      g.fill()

      if (hair === 0) {
        // Short tousled rock hair hugging the natural crown.
        g.beginPath()
        g.moveTo(-r * 0.94, r * 0.15)
        g.quadraticCurveTo(-r * 1.02, -r * 0.72, -r * 0.45, -r * 1.18)
        g.quadraticCurveTo(0, -r * 1.32, r * 0.52, -r * 1.12)
        g.quadraticCurveTo(r * 1.0, -r * 0.68, r * 0.94, r * 0.18)
        g.closePath()
        g.fill()
      } else if (hair === 1) {
        // Fitted beanie / foreshortened cap from 3/4 rear view.
        g.beginPath()
        g.ellipse(0, -r * 0.12, r * 0.97, r * 1.06, -0.05, Math.PI * 0.92, Math.PI * 2.08)
        g.ellipse(r * 0.42, -r * 0.26, r * 0.62, r * 0.17, -0.18, 0, Math.PI * 2)
        g.fill()
      } else if (hair === 2) {
        // Natural medium shoulder-length hair tapering gently past the neck.
        g.beginPath()
        g.moveTo(-r * 0.96, -r * 0.25)
        g.quadraticCurveTo(-r * 1.08, r * 0.75, -r * 0.88, r * 1.48)
        g.quadraticCurveTo(0, r * 1.62, r * 0.88, r * 1.48)
        g.quadraticCurveTo(r * 1.08, r * 0.75, r * 0.96, -r * 0.25)
        g.arc(0, -r * 0.18, r * 0.96, 0, Math.PI, true)
        g.closePath()
        g.fill()
      } else if (hair === 3) {
        // Layered indie/rock shag with soft nape & crown volume.
        g.beginPath()
        g.ellipse(0, -r * 0.08, r * 0.99, r * 1.18, 0.04, 0, Math.PI * 2)
        g.ellipse(-r * 0.18, -r * 0.98, r * 0.46, r * 0.26, -0.22, 0, Math.PI * 2)
        g.ellipse(r * 0.24, -r * 0.94, r * 0.42, r * 0.24, 0.25, 0, Math.PI * 2)
        g.fill()
      } else if (hair === 4) {
        // Tied ponytail / bun seen from behind.
        g.beginPath()
        g.ellipse(-r * 0.28, -r * 0.86, r * 0.3, r * 0.32, -0.25, 0, Math.PI * 2)
        g.ellipse(-r * 0.48, -r * 0.42, r * 0.22, r * 0.56, -0.35, 0, Math.PI * 2)
        g.fill()
      } else {
        // Clean short crop with subtle ear contours.
        g.beginPath()
        g.ellipse(-r * 0.93, r * 0.08, r * 0.13, r * 0.26, -0.08, 0, Math.PI * 2)
        g.ellipse(r * 0.93, r * 0.08, r * 0.13, r * 0.26, 0.08, 0, Math.PI * 2)
        g.fill()
      }
      g.restore()

      // Raised arm(s) emerging anatomically from the deltoid shoulder(s).
      if (f.armMode > 0) {
        const armScale = (r / 25) * 0.98
        const sides = f.armMode === 2 ? [-1, 1] : [f.armSide]
        sides.forEach((s, idx) => {
          const sx = cx + s * sw * 0.7
          const sy = shY + r * 0.12
          const reach = r * 4.55 * f.armLift
          const ex = sx + s * (r * 0.52 + f.armSplay * r * 0.55)
          const ey = sy - reach * 0.48
          const wx = ex - s * r * 0.2 + f.armSplay * r * 0.9
          const wy = sy - reach
          drawArm(g, sx, sy, ex, ey, wx, wy, idx === 0 ? f.pose : f.pose2, s, armScale)
        })
      }
    }

    for (const f of fans) {
      const distNorm = (f.x - midX) / 1550
      const centerBoost = 0.42 + 0.58 * Math.exp(-distNorm * distNorm)
      const rimDx = Math.max(-3.4, Math.min(3.4, (midX - f.x) / 520))
      const rimAlpha = Math.min(0.95, centerBoost * (0.92 - layer * 0.13))
      const [rr, rg, rb] = rimPalette
      // Soft outer amber halo + crisp backlit rim highlight + dark silhouette core.
      paintPerson(f, rimDx * 1.35, -4.2, `rgba(${rr}, ${rg}, ${rb}, ${(rimAlpha * 0.34).toFixed(3)})`)
      paintPerson(f, rimDx, -2.5, `rgba(${rr}, ${rg}, ${rb}, ${rimAlpha.toFixed(3)})`)
      paintPerson(f, 0, 0, coreColor)
    }
  })
}
