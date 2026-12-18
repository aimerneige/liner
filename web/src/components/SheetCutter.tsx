import { Scissors, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { useT } from '../i18n'
import { getRotatedSize, turnPicture } from '../packaging/cropArtwork'
import { OBI_DIMENSION_LIMITS } from '../packaging/obi'
import { cutSheet, estimateLines, guessLayout, initialLines, measurePanels, moveLine, stackedPanel, type PanelId, type Sheet, type SheetCut } from '../packaging/sheets'
import { TurnButtons } from './ArtworkCropper'
import { PreciseRange } from './PreciseRange'
import './cropper.css'

export interface CutRequest {
  source: string
  name: string
  sheet: Sheet
  /** a stackable sheet probably has its panels one above the other (the booklet opens upward) */
  stacked?: boolean
  /** where the lines were last time, when an uploaded sheet is cut again */
  initial?: { layout: number; lines: number[] }
  /** position in a batch (booklet pages) */
  current?: number
  total?: number
  /** closing the dialog ends the batch; skipping goes on with the next picture */
  onStop?: () => void
}

type Box = { width: number; height: number }
/** a line being dragged: a vertical one by index, or the top / bottom edge */
type Handle = number | 'top' | 'bottom'

const LOUPE = 132
const LOUPE_ZOOM = 4
const MAX_TILT = 15
const MIN_HEIGHT = 0.05

/**
 * The one way printed sheets are cut: the whole scan stays in view, solid lines
 * go on the edges of the paper and dashed lines on its folds.
 *
 * Panels one above the other are cut in the same model, the picture turned a
 * quarter anticlockwise so they lie side by side, while the view is turned
 * back a quarter: the scan is seen as it is, its folds running across.
 */
export function SheetCutter({ source, name, stacked: likelyStacked = false, sheet, initial, current = 1, total = 1, onStop, onComplete }: CutRequest & {
  onComplete: (cut: SheetCut | null) => void
}) {
  const t = useT()
  const dialog = useRef<HTMLDialogElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const [natural, setNatural] = useState<Box | null>(null)
  const [room, setRoom] = useState<Box | null>(null)
  const [turn, setTurn] = useState(0)
  const [tilt, setTilt] = useState(0)
  const [layoutIndex, setLayoutIndex] = useState(initial?.layout ?? 0)
  const [lines, setLines] = useState<number[]>(initial?.lines ?? [0, 1])
  const [edges, setEdges] = useState({ top: 0, bottom: 1 })
  /** folds placed by hand stay put; until then they follow the paper's edges */
  const [placed, setPlaced] = useState(!!initial)
  const [heightMm, setHeightMm] = useState(sheet.heightMm)
  const [drag, setDrag] = useState<{ handle: Handle; x: number; y: number } | null>(null)
  const [error, setError] = useState('')
  const [stack, setStack] = useState(false)

  const base = stack ? -90 : 0
  const rotation = base + turn + tilt
  const bounds = useMemo(() => natural && getRotatedSize(natural.width, natural.height, rotation), [natural, rotation])
  const layouts = (stack && sheet.stackedLayouts) || sheet.layouts
  const layout = layouts[layoutIndex]
  const panelName = (id: PanelId) => t(`packaging.sheets.panels.${stack ? stackedPanel(id) : id}`)

  useEffect(() => {
    const element = dialog.current!
    if (!element.open) element.showModal()
    return () => {
      if (element.open) element.close()
    }
  }, [])

  useLayoutEffect(() => {
    const el = stage.current!
    const measure = () => setRoom({ width: el.clientWidth - 36, height: el.clientHeight - 36 })
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  /** start over for the picture as it stands after a quarter turn */
  const restart = (size: Box, quarter: number, chosen?: number, stacked = stack) => {
    const b = getRotatedSize(size.width, size.height, quarter + (stacked ? -90 : 0))
    const active = stacked && sheet.stackedLayouts ? { ...sheet, layouts: sheet.stackedLayouts } : sheet
    const next = chosen ?? guessLayout(active, b.width / b.height)
    setLayoutIndex(next)
    setLines(initialLines(active, next, b.width / b.height))
    setEdges({ top: 0, bottom: 1 })
    setPlaced(false)
  }

  const reset = () => {
    setError('')
    setTurn(0)
    setTilt(0)
    setHeightMm(sheet.heightMm)
    if (natural) restart(natural, 0)
  }

  const move = (handle: Handle, to: number) => {
    if (!bounds) return
    let nextLines = lines
    let nextEdges = edges
    if (handle === 'top') nextEdges = { ...edges, top: Math.max(0, Math.min(edges.bottom - MIN_HEIGHT, to)) }
    else if (handle === 'bottom') nextEdges = { ...edges, bottom: Math.min(1, Math.max(edges.top + MIN_HEIGHT, to)) }
    else nextLines = moveLine(lines, handle, to)

    const fold = typeof handle === 'number' && handle > 0 && handle < lines.length - 1
    if (fold) setPlaced(true)
    else if (!placed) {
      const [a, b] = [nextLines[0], nextLines[nextLines.length - 1]]
      const aspect = ((b - a) * bounds.width) / ((nextEdges.bottom - nextEdges.top) * bounds.height)
      nextLines = estimateLines(layout, aspect, heightMm).map((x) => a + x * (b - a))
    }
    setLines(nextLines)
    setEdges(nextEdges)
  }

  // stacked, the view is turned a quarter: its width runs down the screen
  const fit = stack ? { width: room?.height ?? 0, height: room?.width ?? 0 } : room
  const scale = bounds && fit ? Math.max(0.0001, Math.min(fit.width / bounds.width, fit.height / bounds.height)) : 0
  const view = bounds ? { width: bounds.width * scale, height: bounds.height * scale } : null
  const widths = bounds ? measurePanels(lines, { width: bounds.width, height: (edges.bottom - edges.top) * bounds.height }, heightMm) : []

  const picture = (zoom: number): CSSProperties =>
    natural
      ? { width: natural.width * scale * zoom, height: natural.height * scale * zoom, transform: `translate(-50%, -50%) rotate(${rotation}deg)` }
      : { opacity: 0 }

  async function apply() {
    if (!image.current || !bounds) return
    try {
      const res = cutSheet(image.current, bounds, { lines, ...edges, rotation }, sheet, layout, heightMm)
      if (!stack) return onComplete(res)
      // stand the pieces up again
      const parts = await Promise.all(res.parts.map((part) => turnPicture(part, 90)))
      const whole = res.whole && (await turnPicture(res.whole, 90))
      onComplete({ ...res, parts, whole, stacked: true })
    } catch {
      setError(t('packaging.cropper.errorFailed'))
    }
  }

  const handle = (id: Handle, at: number, label: string) => {
    const across = typeof id === 'number'
    const outer = !across || id === 0 || id === lines.length - 1
    const point = (e: React.PointerEvent) => {
      const box = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect()
      const [x, y] = [(e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height]
      // the view turned a quarter clockwise: its x runs down, its y right to left
      return stack ? { x: y, y: 1 - x } : { x, y }
    }
    const end = () => setDrag(null)
    return (
      <div
        key={id}
        className={'cut-line ' + (across ? 'across' : 'down') + (outer ? ' edge' : ' fold') + (drag?.handle === id ? ' on' : '')}
        data-line={id}
        style={across ? { left: `${at * 100}%` } : { top: `${at * 100}%` }}
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-orientation={across ? 'horizontal' : 'vertical'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(at * 1000) / 10}
        title={label}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          e.currentTarget.focus({ preventScroll: true })
          e.currentTarget.setPointerCapture(e.pointerId)
          setDrag({ handle: id, x: at, y: point(e).y, ...(across ? {} : { x: point(e).x, y: at }) })
        }}
        onPointerMove={(e) => {
          if (drag?.handle !== id) return
          const p = point(e)
          move(id, across ? p.x : p.y)
          setDrag({ handle: id, ...p })
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.01 : 0.001
          // turned a quarter, the paper's top and bottom edges move left and right reversed
          const sideways = stack && !across ? -1 : 1
          const by = { ArrowLeft: -step * sideways, ArrowUp: -step, ArrowRight: step * sideways, ArrowDown: step }[e.key]
          if (!by) return
          e.preventDefault()
          move(id, at + by)
        }}
      >
        <i />
      </div>
    )
  }

  const lineLabel = (i: number) => {
    if (i === 0) return t(stack ? 'packaging.cutter.edgeTop' : 'packaging.cutter.edgeLeft')
    if (i === lines.length - 1) return t(stack ? 'packaging.cutter.edgeBottom' : 'packaging.cutter.edgeRight')
    return t('packaging.cutter.fold', { a: panelName(layout[i - 1].id), b: panelName(layout[i].id) })
  }

  // the line itself, not the pointer, is what the loupe is centred on
  const focus = drag && {
    x: typeof drag.handle === 'number' ? lines[drag.handle] : Math.max(0, Math.min(1, drag.x)),
    y: typeof drag.handle === 'number' ? Math.max(0, Math.min(1, drag.y)) : edges[drag.handle],
  }

  return createPortal(
    <dialog
      ref={dialog}
      className="artwork-cropper cropper cutter"
      data-sheet={sheet.kind}
      aria-labelledby="cut-title"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onStop?.()
        onComplete(null)
      }}
    >
      <header>
        <div>
          <h2 id="cut-title">{t('packaging.cutter.title', { sheet: t(`packaging.sheets.names.${sheet.kind}`) })}</h2>
          <p title={name}>{name}</p>
        </div>
        {total > 1 && (
          <span className="chip accent" role="status">
            {t('packaging.cropper.batchProgress', { current, total })}
          </span>
        )}
        <button type="button" className="icon-btn sm" aria-label={t('packaging.cropper.closeAria')} onClick={() => {
          onStop?.()
          onComplete(null)
        }}>
          <X size={18} />
        </button>
      </header>

      {layouts.length > 1 && (
        <div className="cut-layouts" role="group" aria-label={t('packaging.cutter.layout')}>
          <span>{t('packaging.cutter.layout')}</span>
          {layouts.map((l, i) => (
            <button
              key={i}
              type="button"
              className={'crop-preset-chip' + (i === layoutIndex ? ' on' : '')}
              aria-pressed={i === layoutIndex}
              disabled={!natural}
              onClick={() => natural && i !== layoutIndex && restart(natural, turn, i)}
            >
              {l.map((p) => panelName(p.id)).join(stack ? ' / ' : ' | ')}
            </button>
          ))}
          {!!sheet.stackedLayouts && (
            <span className="seg cut-arrange" role="group" aria-label={t('packaging.cutter.arrange')}>
              {[false, true].map((on) => (
                <button
                  key={String(on)}
                  type="button"
                  className={'crop-preset-chip' + (stack === on ? ' on' : '')}
                  aria-pressed={stack === on}
                  disabled={!natural}
                  onClick={() => {
                    if (!natural || stack === on) return
                    setStack(on)
                    restart(natural, turn, undefined, on)
                  }}
                >
                  {t(on ? 'packaging.cutter.stacked' : 'packaging.cutter.sideBySide')}
                </button>
              ))}
            </span>
          )}
        </div>
      )}

      <div ref={stage} className="crop-stage cut-stage">
        <div className={'cut-view' + (stack ? ' stacked' : '')} data-stacked={stack || undefined} style={view ?? undefined}>
          <img
            ref={image}
            src={source}
            alt={t('packaging.cropper.imageAlt')}
            draggable={false}
            style={picture(1)}
            onLoad={(e) => {
              if (natural) return
              const size = { width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight }
              setNatural(size)
              if (initial) return
              // tall scans are stacked; so are squarish ones of a booklet that opens upward
              const aspect = size.width / size.height
              const one = sheet.layouts.at(-1)![0].mm / sheet.heightMm
              const stacked = !!sheet.stackedLayouts && (aspect < 0.8 * one || (likelyStacked && aspect < 1.25 * one))
              setStack(stacked)
              restart(size, 0, undefined, stacked)
            }}
            onError={() => setError(t('packaging.cropper.errorFailed'))}
          />
          {view && (
            <>
              <div className="cut-veil" style={{ inset: `0 0 ${(1 - edges.top) * 100}% 0` }} />
              <div className="cut-veil" style={{ inset: `${edges.bottom * 100}% 0 0 0` }} />
              {[
                [0, lines[0]],
                [lines[lines.length - 1], 1],
              ].map(([a, b], i) => (
                <div
                  key={i}
                  className="cut-veil"
                  style={{ left: `${a * 100}%`, right: `${(1 - b) * 100}%`, top: `${edges.top * 100}%`, bottom: `${(1 - edges.bottom) * 100}%` }}
                />
              ))}
              {layout.map((p, i) => (
                <div
                  key={p.id}
                  className="cut-panel"
                  style={{
                    left: `${lines[i] * 100}%`,
                    width: `${(lines[i + 1] - lines[i]) * 100}%`,
                    top: `${edges.top * 100}%`,
                    bottom: `${(1 - edges.bottom) * 100}%`,
                  }}
                >
                  <span className={!stack && (lines[i + 1] - lines[i]) * view.width < 70 ? 'narrow' : ''}>
                    {panelName(p.id)}
                    {sheet.kind !== 'page' && sheet.kind !== 'extra' && <small>{widths[i]?.toFixed(1)} mm</small>}
                  </span>
                </div>
              ))}
              {handle('top', edges.top, t(stack ? 'packaging.cutter.edgeRight' : 'packaging.cutter.edgeTop'))}
              {handle('bottom', edges.bottom, t(stack ? 'packaging.cutter.edgeLeft' : 'packaging.cutter.edgeBottom'))}
              {lines.map((x, i) => handle(i, x, lineLabel(i)))}
              {focus && (
                <div
                  className={'cut-loupe' + (typeof drag!.handle === 'number' ? '' : ' down')}
                  aria-hidden="true"
                  style={{
                    width: LOUPE,
                    height: LOUPE,
                    // beside the line and above a finger, but never off the stage
                    left: focus.x * view.width + (focus.x > 0.5 ? -LOUPE - 26 : 26),
                    top: Math.max(0, Math.min(Math.max(0, view.height - LOUPE), focus.y * view.height - LOUPE * 0.9)),
                  }}
                >
                  <div
                    style={{
                      width: view.width * LOUPE_ZOOM,
                      height: view.height * LOUPE_ZOOM,
                      left: LOUPE / 2 - focus.x * view.width * LOUPE_ZOOM,
                      top: LOUPE / 2 - focus.y * view.height * LOUPE_ZOOM,
                    }}
                  >
                    <img src={source} alt="" style={picture(LOUPE_ZOOM)} />
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <p className="crop-guidance">{t(layout.length > 1 ? 'packaging.cutter.guidance' : 'packaging.cutter.guidanceSingle')}</p>

      <div className="crop-control">
        <span>{t('packaging.cutter.straighten')}</span>
        <PreciseRange
          label={t('packaging.cutter.straighten')}
          value={tilt}
          min={-MAX_TILT}
          max={MAX_TILT}
          step={0.1}
          decimals={1}
          unit="°"
          disabled={!natural}
          onChange={setTilt}
        />
        <TurnButtons
          onTurn={(by) => {
            const next = (turn + by + 360) % 360
            setTurn(next)
            if (natural) restart(natural, next)
          }}
        />
      </div>
      {sheet.kind === 'obi' && (
        <div className="crop-control">
          <span>{t('packaging.cutter.obiHeight')}</span>
          <PreciseRange
            label={t('packaging.cutter.obiHeight')}
            value={heightMm}
            min={OBI_DIMENSION_LIMITS.heightMm.min}
            max={OBI_DIMENSION_LIMITS.heightMm.max}
            step={0.5}
            decimals={1}
            unit=" mm"
            onChange={setHeightMm}
          />
        </div>
      )}
      {error && (
        <p className="crop-error" role="alert">
          {error}
        </p>
      )}
      <div className="crop-actions">
        <button type="button" className="btn ghost sm" onClick={reset}>
          {t('packaging.cropper.resetCrop')}
        </button>
        <div>
          <button type="button" className="btn" onClick={() => onComplete(null)}>
            {total > 1 ? t('packaging.cropper.skipImage') : t('packaging.cropper.cancelUpload')}
          </button>
          <button type="button" className="btn primary crop-apply" disabled={!natural} onClick={() => void apply()}>
            <Scissors size={14} /> {t('packaging.cutter.apply')}
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
