import { animate, useReducedMotion } from 'motion/react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { foldGrid } from '../packaging/booklet'

interface Props {
  format: 'accordion' | 'sheet'
  /** an accordion that unfolds downward */
  top?: boolean
  count: number
  /** width of a panel by its height, when every panel is a picture of its own */
  ratio?: number
  focus: number | null
  singleScan: boolean
  renderPage: (index: number) => ReactNode
  select: (index: number) => void
  replay: number
}

export function Foldout({ format, top = false, count, ratio: panelRatio = 1, focus, singleScan, renderPage, select, replay }: Props) {
  const { columns, rows } = foldGrid(format, count, top)
  /** a single column is read by swiping up and down */
  const column = columns === 1 && rows > 1
  const stage = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState({ width: 0, height: 0 })
  const reduced = useReducedMotion()
  const single = count === 1
  const [flat, setFlat] = useState(false)
  const total = singleScan ? rows * columns : count
  const [aspect, setAspect] = useState(1)
  const ratio = single ? (aspect * rows) / columns : panelRatio
  const height = total === 1 ? Math.min(room.width, room.height) / rows : Math.min(room.width / ratio, room.height)
  const width = height * ratio
  const scale = Math.min(room.width / (columns * width || 1), room.height / (rows * height || 1), 1)
  const index = focus ?? 0
  const cx = focus === null ? (columns - 1) / 2 : index % columns
  const cy = focus === null ? (rows - 1) / 2 : Math.floor(index / columns)
  const touch = useRef(0)

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setRoom(entry.contentRect))
    observer.observe(stage.current!)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    const el = stage.current!
    // Open the rows first, then the columns. Alternating rotations share an
    // edge when the distance between centres is side length × cos(angle).
    const draw = (progress: number) => {
      const split = rows > 1 && columns > 1 ? 0.48 : 0
      const pitch = rows === 1 ? 0 : 82 * Math.max(0, 1 - progress / (split || 1))
      const yaw = columns === 1 ? 0 : (split ? 89.98 : 82) * Math.min(1, (1 - progress) / (1 - split))
      // For cross-folds the closed zigzag lies flat in the row until
      // the horizontal creases have opened. Then the stack fans out.
      el.style.setProperty('--stack', (split ? -yaw : 0) + 'deg')
      el.style.setProperty('--pitch', pitch + 'deg')
      el.style.setProperty('--yaw', yaw + 'deg')
      el.style.setProperty('--shade', String((pitch + yaw) / 450))
    }
    setFlat(!!reduced)
    if (reduced) return draw(1)
    draw(0)
    const animation = animate(0, 1, { duration: rows > 1 ? 1.25 : 0.95, ease: 'easeInOut', onUpdate: draw, onComplete: () => setFlat(true) })
    return () => animation.stop()
  }, [columns, rows, reduced, replay])

  return (
    <div
      className={'bk-stage' + (column ? ' column' : '')}
      ref={stage}
      onTouchStart={(e) => {
        touch.current = column ? e.touches[0].clientY : e.touches[0].clientX
      }}
      onTouchEnd={(e) => {
        const dx = touch.current - (column ? e.changedTouches[0].clientY : e.changedTouches[0].clientX)
        if (Math.abs(dx) <= 55 || total === 1) return
        const next = focus === null ? (dx > 0 ? 0 : total - 1) : index + Math.sign(dx)
        if (next >= 0 && next < total) select(next)
      }}
      onLoadCapture={(e) => {
        const img = e.target
        if (singleScan && img instanceof HTMLImageElement && img.naturalHeight) setAspect(img.naturalWidth / img.naturalHeight)
      }}
    >
      <div
        className="bk-paper"
        style={{
          transition: room.width && room.height ? undefined : 'none',
          width,
          height,
          transform: `scale(${focus === null ? scale : 1}) translate(${((columns - 1) / 2 - cx) * 100}%, ${((rows - 1) / 2 - cy) * 100}%)`,
        }}
      >
        {flat && total === 1 ? (
          <div
            className="bk-panel"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: columns * 100 + '%',
              height: rows * 100 + '%',
              left: (1 - columns) * 50 + '%',
              top: (1 - rows) * 50 + '%',
            }}
          >
            {renderPage(0)}
          </div>
        ) : (
          Array.from({ length: rows }, (_, y) => (
            <div
              key={y}
              className="bk-row"
              style={{
                transform: `translateY(calc(${100 * (y - (rows - 1) / 2)}% * cos(var(--pitch)))) rotateX(calc(${y % 2 ? -1 : 1} * var(--pitch))) rotateY(var(--stack))`,
              }}
            >
              {Array.from({ length: columns }, (_, x) => {
                const i = y * columns + x
                const blank = !single && i >= count
                return (
                  <div
                    key={x}
                    className={'bk-panel' + (blank || total === 1 ? '' : ' selectable')}
                    style={{
                      transform: `translateX(calc(${100 * (x - (columns - 1) / 2)}% * cos(var(--yaw)))) rotateY(calc(${x % 2 ? -1 : 1} * var(--yaw)))`,
                    }}
                    onClick={
                      blank
                        ? undefined
                        : (e) => {
                            e.stopPropagation()
                            if (total > 1) select(i)
                          }
                    }
                  >
                    {single ? (
                      <div
                        style={{
                          position: 'absolute',
                          width: columns * 100 + '%',
                          height: rows * 100 + '%',
                          left: -x * 100 + '%',
                          top: -y * 100 + '%',
                        }}
                      >
                        {renderPage(0)}
                      </div>
                    ) : (
                      !blank && renderPage(i)
                    )}
                  </div>
                )
              })}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
