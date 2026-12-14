import { glow, randomSequence, surface } from './textures'

export function curtains() {
  return surface(2048, 1024, g => {
    const random = randomSequence(17)
    for (let i = 0; i < 2048; i++) {
      const n = Math.sin(i / 14) * .55 + Math.sin(i / 6.5) * .23 + .15 * random() + .6
      g.fillStyle = `rgb(${25 + n * 49}, ${6 + n * 4}, ${12 + n * 6})`
      g.fillRect(i, 0, 1, 1024)
    }
    g.globalCompositeOperation = 'lighter'
    for (const x of [495, 1553]) glow(g, x, 350, 450, 400, '#d5321785')
    glow(g, 1024, 658, 580, 178, '#ff631d')
    for (let i = 0; i < 130; i++) {
      glow(g, random()*2048, 630 - random() * 200, 100 + random()*140, 35 + random()*120, '#ff592315')
    }
    for (let i = 0; i < 1650; i++) {
      g.fillStyle = '#fca95170'
      g.fillRect(random()*2048, random()*780, random()*2, random()*3)
    }
  })
}

export function spotlight() {
  return surface(100, 150, g => {
    g.fillStyle = '#0e090b'
    g.fillRect(44, 0, 12, 66)
    g.fillRect(9, 37, 82, 70)
    g.fillStyle = '#291d1d'
    g.fillRect(15, 28, 70, 81)
    g.fillStyle = '#100c0b'
    g.beginPath()
    g.arc(50, 103, 45, 0, 7)
    g.fill()
    g.fillStyle = '#ffbe70'
    g.beginPath()
    g.ellipse(50, 121, 34, 19, 0, 0, 7)
    g.fill()
    glow(g, 50, 116, 43, 30, 'white')
  })
}

export function backline() {
  return surface(300, 450, g => {
    g.fillStyle = '#0c090c'
    g.fillRect(0, 0, 300, 450)
    g.strokeStyle = '#a76549'
    g.lineWidth = 3
    g.strokeRect(8, 9, 284, 432)
    g.fillStyle = '#37241e'
    g.fillRect(14, 15, 272, 51)
    for (let i = 0; i < 11; i++) {
      g.fillStyle = i ? '#100d0c' : '#ff5f32'
      g.beginPath()
      g.arc(32 + i*23, 42, 8, 0, 7)
      g.fill()
    }
    for (const x of [82,218]) for (const y of [174,347]) {
      g.fillStyle = '#241c1c'
      g.beginPath()
      g.arc(x, y, 65, 0, 7)
      g.fill()
      glow(g, x, y, 60, 60, '#000')
    }
    g.fillStyle = '#100a0a99'
    for (let i = 70; i < 450; i+=4) g.fillRect(0, i, 300, 2)
    g.fillStyle = '#cea377'
    g.font = 'italic bold 24px serif'
    g.fillText('Liner', 120, 106)
  })
}

export function microphone() {
  return surface(360, 552, g => {
    g.lineWidth = 5
    g.strokeStyle = '#120c0d'
    g.stroke(new Path2D('M201 38 Q85 184 166 319 T93 552 M196 38 L196 497 L121 551 M195 497 L266 551 M196 497 V552'))
    g.fillStyle = '#171012'
    g.fillRect(190, 40, 12, 458)
    g.fillRect(186, 238, 20, 42)
    g.fillStyle = '#af795a'
    g.fillRect(200, 40, 2, 458)
    g.translate(194, 37)
    g.rotate(.19)
    g.fillStyle = '#100c10'
    g.fillRect(-57, -11, 113, 22)
    g.beginPath()
    g.arc(-63, 0, 19, 0, 7)
    g.fill()
    g.fillStyle = '#ad7346'
    g.fillRect(-56, -10, 106, 2)
    g.fillRect(-50, -13, 4, 26)
  })
}

export function drums() {
  return surface(900, 500, g => {
    function oval(x: number, y: number, w: number, h: number, color: string) {
      g.fillStyle = color
      g.beginPath()
      g.ellipse(x, y, w, h, 0, 0, 7)
      g.fill()
    }
    for (const [x, y] of [[145, 91], [746, 135], [627, 51], [235, 173]]) {
      g.fillStyle = '#120c0d'
      g.fillRect(x-3, y-30, 6, 485-y)
      g.strokeStyle = '#120c0d'
      g.lineWidth = 5
      g.stroke(new Path2D(`M${x-53} 483 l53 -97 l53 97`))
      g.save()
      g.translate(x, y)
      g.rotate(x < 400 ? .13 : -.15)
      oval(0, 0, 113, 10, '#2c1814')
      oval(0, -6, 39, 12, '#2c1814')
      oval(0, -8, 113, 3, '#d28e47')
      g.restore()
    }
    for (const [x, y, w, h] of [[268, 249, 189, 151], [389, 143, 155, 98], [554, 162, 152, 96], [662, 268, 166, 73]]) {
      g.fillStyle = '#171015'
      g.fillRect(x-w/2, y, w, h)
      for (let i = -2; i <= 2; i++) {
        g.fillStyle = '#794739'
        g.fillRect(x + i*w*.226, y, 4, h)
        g.fillStyle = '#110a0a'
        if (Math.abs(i) === 2) g.fillRect(x + i*w*.226, y+h, 5, 460-y-h)
      }
      oval(x, y, w/2, 10, '#8c5941')
      oval(x, y+h, w/2, 8, '#26191a')
    }
    oval(467, 361, 139, 139, '#120c11')
    oval(467, 361, 132, 132, '#946041')
    oval(467, 361, 128, 128, '#110e11')
    g.fillStyle = '#e6bb8f'
    g.font = 'italic bold 54px serif'
    g.textAlign = 'center'
    g.fillText('Liner', 467, 374)
  })
}

export function audience(layer: number) {
  return surface(2048, 380, g => {
    const random = randomSequence(144 + layer)
    const color = ['#36131b', '#210d14', '#100910'][layer]
    g.fillStyle = color
    g.strokeStyle = color
    g.lineCap = 'round'
    for (let x = 0; x < 2100; x += 20 + random()*50) {
      const y = 185 + random() * 81
      const r = 21 + random()*15
      g.beginPath()
      g.ellipse(x, y, r, r*1.2, 0, 0, 7)
      g.fill()
      g.beginPath()
      g.ellipse(x, y + r*3, r*2.3, r*2, 0, 0, 7)
      g.fill()
      g.fillRect(x-r, y+62, 2*r, 180)
      if (random() > .22) continue
      g.save()
      g.translate(x, y+72)
      g.rotate(random() * .85 - .42)
      g.lineWidth = 26
      g.beginPath()
      g.moveTo(0, 0)
      g.lineTo(0, -160)
      g.stroke()
      g.fillRect(-15, -190, 30, 40)
      g.lineWidth = 6
      for (let j = -2; j <= 2; j++) {
        g.beginPath()
        g.moveTo(j * 6, -187)
        g.lineTo(j * 10, -211 + random() * 14)
        g.stroke()
      }
      g.restore()
    }
  })
}
