import { useLayoutEffect, useRef, useState } from 'react'
import { engine } from '../core/engine'
import { observeLyricFit } from '../core/fit'
import { lineProgress, useLyricState } from '../core/hooks'
import { fmtTime } from '../core/text'
import { seekToLine, type StyleProps } from './common'
import { digitMetrics, gridSize, icons, lyricPage, matrix, typeset, useFont, type Row } from './vfd'
import { Tr } from '../components/Tr'

interface DisplayProps extends Pick<StyleProps, 'lyrics' | 'track' | 'settings'> {
  number: string
  playing: boolean
  duration: number
  message: string
}

interface Target {
  index: number
  top: number
  height: number
}

const { pause, play } = icons

export function CDDisplay({ lyrics, track, settings, number, playing, duration, message }: DisplayProps) {
  const screen = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { index } = useLyricState(lyrics)
  const { font, failed: fontFailed } = useFont()
  const [noCanvas, setNoCanvas] = useState(false)
  const failed = fontFailed || noCanvas
  const [targets, setTargets] = useState<Target[]>([])
  const { showRoman, showTranslation, pangu, fontScale } = settings
  const { title, artist, album } = track

  useLayoutEffect(() => {
    const view = screen.current!
    const el = canvas.current!
    const ctx = el.getContext('2d')
    if (!ctx) setNoCanvas(true)
    if (!ctx || !font) return
    const lines = lyrics?.lines ?? []
    const { cell, top: inkTop } = digitMetrics(font)
    let unsubscribe: (() => void) | undefined

    let lastSize = ''
    const draw = () => {
      const dpr = window.devicePixelRatio
      const { pitch, cols, rows } = gridSize(view.clientWidth * dpr, view.clientHeight * dpr, dpr, fontScale)
      const size = [dpr, pitch, cols, rows].join('/')
      if (!cols || !rows || lastSize === size) return
      lastSize = size
      unsubscribe?.()
      el.width = cols * pitch
      el.height = rows * pitch
      el.style.width = el.width / dpr + 'px'
      el.style.height = el.height / dpr + 'px'
      el.dataset.pitch = String(pitch)
      const { dot, icon, ink, label, rule } = matrix(ctx, pitch, cols, rows, font)
      const compact = rows < 112
      const top = compact ? 22 : 39
      const bottom = rows < 86 ? rows - 2 : rows - 21
      const divider = compact ? cell * number.length + 7 : Math.max(5 * cell + 7, number.length * 2 * cell + 9)
      for (let y = 4; y < top - 5; y += 2) dot(divider, y, 2)
      if (!compact) label('TRACK', 5, 4 - inkTop, 5 * cell, 3)
      label(number, compact ? 4 : Math.floor((divider - number.length * 2 * cell) / 2), compact ? 3 : 15 - 2 * inkTop, divider, 5, compact ? 1 : 2)
      label(title, divider + 5, 3, cols - divider - 20, 5)
      if (!compact) label(artist, divider + 5, 20, cols - divider - 20, 3)
      icon(playing ? play : pause, cols - 11, compact ? 6 : 15)
      rule(top - 2)
      if (rows >= 86) {
        const time = fmtTime(duration)
        const end = cols - 5 - time.length * cell
        rule(bottom + 1)
        label(compact ? artist : album, 5, bottom + 3, end - 10, 3)
        label(time, end, bottom + 4, time.length * cell, 4)
      }

      const height = bottom - top
      if (!lines.length) {
        const msg = typeset(font, message, cols - 8)
        const space = height - msg.length * 18
        const start = top + Math.floor(space / 2) + (space >= 38 ? 18 : 0)
        if (space >= 38) {
          for (let y = -14; y <= 14; y++) {
            for (let x = -14; x <= 14; x++) {
              const r = Math.round(Math.hypot(x, y))
              if (r === 14 || r === 4 || (r > 5 && r < 14 && Math.abs(x + y) < 4)) {
                dot(Math.floor(cols / 2) + x, start - 20 + y, 3)
              }
            }
          }
        }
        msg.forEach((row, i) => ink(row, Math.floor((cols - row.width) / 2), start + i * 18, 4))
        setTargets([])
        return
      }
      const focus = Math.max(0, Math.min(index, lines.length - 1))
      const line = lines[focus]
      const width = cols - 14
      const original = typeset(font, line.text, width, line.wordTimed ? line.words : undefined, pangu)
      const captions = [
        ...(showRoman && line.romanization ? typeset(font, line.romanization, width) : []),
        ...(showTranslation && line.translation ? typeset(font, line.translation, width) : []),
      ]
      const active = [...original, ...captions]
      const step = Math.max(12, ...active.map((r) => r.height)) + 3
      const capacity = Math.max(1, Math.floor((height + 3) / step))
      const blockHeight = Math.max(1, Math.min(capacity, active.length)) * step - 3
      const start = top + Math.floor((height - blockHeight) / 2)
      const hits: Target[] = []
      const target = (i: number, y: number, h: number) => {
        hits.push({ index: i, top: (y - 2) / rows, height: (h + 4) / rows })
      }
      target(focus, start, blockHeight)
      // Only whole, readable rows and their matching click targets enter the viewport.
      for (const direction of [-1, 1]) {
        let edge = direction < 0 ? start : start + blockHeight
        for (let i = focus + direction; lines[i]; i += direction) {
          const context = typeset(font, lines[i].text, width, undefined, pangu)
          const h = context.reduce((sum, row) => sum + row.height + 3, -3)
          const y = direction < 0 ? edge - 7 - h : edge + 7
          if (y < top || y + h > bottom) break
          target(i, y, h)
          let cursor = y
          for (const row of context) {
            ink(row, 12, cursor, 2)
            cursor += row.height + 3
          }
          edge = direction < 0 ? y : y + h
        }
      }
      setTargets(hits.sort((a, b) => a.index - b.index))
      if (index === focus) icon(play, 3, start + 3)
      const paged = active.length > capacity
      let previous: Row[] = []
      let lastTime = NaN
      const paint = (t: number) => {
        if (t === lastTime) return
        lastTime = t
        const page = paged ? lyricPage(original, captions, capacity, lineProgress(line, t), t) : active
        for (let r = 0; r < Math.max(previous.length, page.length); r++) {
          const row = page[r]
          const y = start + r * step
          const changed = previous[r] !== row
          if (changed && previous[r]) {
            for (let dy = 0; dy < previous[r].height; dy++) for (let x = 12; x < cols; x++) dot(x, y + dy, 0)
          }
          if (!row) continue
          const main = !captions.includes(row)
          const timed = main && line.wordTimed && index === focus
          if (!changed && !timed) continue
          const level = index !== focus ? 2 : !main ? 3 : timed ? 4 : 5
          ink(row, 12, y, level, 1, timed ? t : undefined)
        }
        previous = page
      }
      paint(engine.time)
      if (line.wordTimed || paged) unsubscribe = engine.subscribe(({ t }) => paint(t))
    }
    const observer = new ResizeObserver(draw)
    observer.observe(view)
    draw()
    window.addEventListener('resize', draw)
    return () => {
      unsubscribe?.()
      observer.disconnect()
      window.removeEventListener('resize', draw)
    }
  }, [font, lyrics, index, number, playing, title, artist, album, duration, message, fontScale, showRoman, showTranslation, pangu])

  useLayoutEffect(() => {
    if (!failed) return
    const view = screen.current!
    const active = view.querySelector<HTMLElement>('[aria-current="true"]')
    if (!active) return
    const center = () => {
      view.scrollTop = active.offsetTop - Math.max(0, (view.clientHeight - active.offsetHeight) / 2)
    }
    return observeLyricFit(active, 0.94, view, center)
  }, [failed, index, lyrics, showRoman, showTranslation, fontScale])

  return (
    <div className="hf-vfd">
      <div className="hf-matrix" ref={screen} data-failed={failed} title={title + ' · ' + artist}>
        <canvas ref={canvas} aria-hidden="true" />
        <header>
          <h2>{title}</h2>
          <span>
            {number} · {artist} · {album} · {fmtTime(duration)}
          </span>
        </header>
        {lyrics?.lines.length ? (
          <div className="hf-lines">
            {(failed ? lyrics.lines.map((_, index) => ({ index, top: 0, height: 1 })) : targets).map(({ index: i, top, height }) => {
              const line = lyrics.lines[i]
              if (!line) return null
              return (
                <button
                  key={line.id}
                  data-line={i}
                  style={failed ? undefined : { top: top * 100 + '%', height: height * 100 + '%' }}
                  tabIndex={i === Math.max(0, index) ? 0 : -1}
                  aria-current={i === index}
                  onClick={() => seekToLine(line)}
                >
                  {line.text}
                  {showRoman && line.romanization && <small>{line.romanization}</small>}
                  {showTranslation && line.translation && <Tr as="span" className="hf-translation">{line.translation}</Tr>}
                </button>
              )
            })}
          </div>
        ) : (
          <div className="hf-blank">{message}</div>
        )}
      </div>
    </div>
  )
}
