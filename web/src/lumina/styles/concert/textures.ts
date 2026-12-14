// Paint the emissive surfaces once. The camera and light rigs move in world space.
type Paint = CanvasRenderingContext2D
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
    glow(g, 128, 128, 128, 128, '#ffffff55')
    glow(g, 128, 128, 52, 52, '#ffffffaa')
    glow(g, 128, 128, 128, 3, '#ffffffaa')
    glow(g, 128, 128, 14, 14, '#fff')
    glow(g, 128, 128, 8, 8, '#fff')
  })
}

export function beam() {
  return surface(256, 512, g => {
    const random = randomSequence(217)
    const fade = g.createLinearGradient(0, 0, 0, 512)
    fade.addColorStop(0, '#fff')
    fade.addColorStop(0.12, '#ffffff75')
    fade.addColorStop(0.55, '#ffffff25')
    fade.addColorStop(1, '#ffffff00')
    g.fillStyle = fade
    for (let i = 0; i < 65; i++) {
      const x = random() * 152
      g.globalAlpha = 0.045
      g.beginPath()
      g.moveTo(121, 0)
      g.lineTo(135, 0)
      g.lineTo(x + 104, 512)
      g.lineTo(x, 512)
      g.fill()
    }
  })
}

export function videoWall() {
  return surface(1536, 640, g => {
    const random = randomSequence(25)
    g.fillStyle = '#080a27'
    g.fillRect(0, 0, 1536, 640)
    g.globalCompositeOperation = 'lighter'
    glow(g, 768, 590, 1050, 350, '#3031ae')
    for (let i = 0; i < 740; i++) {
      const x = random() * 1536
      const y = 570 - 180 * Math.cos(x / 245) + (random() - .5) * 230
      glow(g, x, y, random() * 260, random() * 70, i % 3 ? '#1443ee12' : '#ae31ff26')
    }
    for (let i = 0; i < 2600; i++) {
      const x = random() * 1536, y = random() * 640
      const r = random() ** 4 * 3
      g.fillStyle = '#a2ccff94'
      g.fillRect(x, y, r, r)
      if (r > 2.9) glow(g, x, y, 9, 9, '#95ceff')
    }
    g.globalCompositeOperation = 'source-over'
    g.fillStyle = '#00042830'
    for (let i = 0; i < 640; i += 4) g.fillRect(0, i, 1536, 1)
    g.fillStyle = '#acdbff'
    g.fillRect(0, 0, 1536, 3)
    g.fillRect(0, 636, 1536, 4)
  })
}

export function stands() {
  return surface(2048, 256, g => {
    const random = randomSequence(1)
    g.fillStyle = '#08091e'
    g.fillRect(0, 0, 2048, 256)
    glow(g, 960, 160, 990, 156, '#482380')
    for (let i = 0; i < 8200; i++) {
      const x = random() * 2048, y = random() * 183
      if (x % 172 < 11) continue
      g.fillStyle = ['#6ebfff', '#8878ee', '#eb97fd', '#ffffff'][i % 4]
      g.globalAlpha = random()
      g.fillRect(x, y, 1 + random() * 3, 3 + random() * 4)
    }
    g.globalAlpha = 1
    g.fillStyle = '#2c4fa2'
    g.fillRect(0, 190, 2048, 19)
    g.fillStyle = '#abcfff'
    g.fillRect(0, 196, 2048, 4)
    for (let i = 0; i < 2048; i += 24) g.fillRect(i, 223, 7, 3)
  })
}

export function truss() {
  return surface(512, 64, g => {
    g.lineWidth = 4
    g.strokeStyle = '#4f5265'
    g.beginPath()
    for (let i = 0; i < 512; i += 64) {
      g.moveTo(i, 6)
      g.lineTo(i+64, 58)
      g.moveTo(i, 58)
      g.lineTo(i+64, 6)
    }
    g.stroke()
    for (const y of [0, 53]) {
      g.fillStyle = '#080615'
      g.fillRect(0, y, 512, 11)
      g.fillStyle = '#858697'
      g.fillRect(0, y + 7, 512, 3)
    }
  })
}
