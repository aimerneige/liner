import { RotateCcw, RotateCw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Cropper, { type Area, type Size } from 'react-easy-crop'
import 'react-easy-crop/react-easy-crop.css'
import { useT } from '../i18n'
import { cropArtwork, getRotatedSize, reduceRatio } from '../packaging/cropArtwork'
import { LABEL_INNER_RATIO, LABEL_OUTER_RATIO } from '../packaging/disc'
import type { PictureCut } from '../packaging/pictureCut'
import { PreciseRange } from './PreciseRange'
import './cropper.css'

export interface CropRequest {
  source: string
  name: string
  /** a disc label: shows the disc's rim and centre hole */
  round?: boolean
  /** width by height of what it is printed on; a square without */
  aspect?: number
}

export interface SquareCrop {
  /** which part of the picture it is */
  cut: PictureCut
  /** the part as a picture of its own, a PNG data URL */
  picture: () => string
}

const MAX_ZOOM = 12
const GUIDE_KEY = 'liner.cropGuide'
const SQUARE = { width: 1, height: 1 }

/** Pictures of a fixed shape (disc labels, avatars, artists, box sets): move and zoom. Printed sheets go to SheetCutter. */
export function ArtworkCropper({ source, name, round = false, aspect = 1, onComplete }: CropRequest & { onComplete: (crop: SquareCrop | null) => void }) {
  const t = useT()
  const dialog = useRef<HTMLDialogElement>(null)
  const image = useRef<HTMLImageElement | null>(null)
  const area = useRef<Area | null>(null)
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [size, setSize] = useState<Size | null>(null)
  const [error, setError] = useState('')
  const [guide, setGuide] = useState(() => localStorage.getItem(GUIDE_KEY) === '1')

  useEffect(() => {
    const element = dialog.current!
    if (!element.open) element.showModal()
    setOpen(true)
    return () => {
      if (element.open) element.close()
    }
  }, [])

  const rotate = (value: number) => setRotation(((((Math.round(value) + 180) % 360) + 360) % 360) - 180)

  function apply() {
    const [img, a] = [image.current, area.current]
    if (!img || !a) return
    const box = getRotatedSize(img.naturalWidth, img.naturalHeight, rotation)
    onComplete({
      cut: { rotation, x: a.x / box.width, y: a.y / box.height, w: a.width / box.width, h: a.height / box.height },
      picture: () => cropArtwork(img, a, aspect === 1 ? SQUARE : reduceRatio(a.width, a.height), rotation),
    })
  }

  return createPortal(
    <dialog
      ref={dialog}
      className="artwork-cropper cropper"
      aria-labelledby="crop-title"
      onKeyDown={(event) => event.stopPropagation()}
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        onComplete(null)
      }}
    >
      <header>
        <div>
          <h2 id="crop-title">{t('packaging.cropper.title')}</h2>
          <p title={name}>{name}</p>
        </div>
        <button type="button" className="icon-btn sm" aria-label={t('packaging.cropper.closeAria')} onClick={() => onComplete(null)}>
          <X size={18} />
        </button>
      </header>

      <div className="crop-stage">
        {open && (
          <Cropper
            image={source}
            crop={crop}
            zoom={zoom}
            rotation={rotation}
            aspect={aspect}
            minZoom={1}
            maxZoom={MAX_ZOOM}
            cropShape={round ? 'round' : 'rect'}
            showGrid={!round}
            disableAutomaticStylesInjection
            keyboardStep={10}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onRotationChange={rotate}
            onCropSizeChange={setSize}
            onCropAreaChange={(_, pixels) => {
              area.current = pixels
              setReady(pixels.width > 0 && pixels.height > 0)
            }}
            setImageRef={(ref) => {
              image.current = ref.current
            }}
            mediaProps={{
              alt: t('packaging.cropper.imageAlt'),
              onError: () => {
                setReady(false)
                setError(t('packaging.cropper.errorFailed'))
              },
            }}
            cropperProps={{ 'aria-label': t('packaging.cropper.cropAreaAria') }}
          />
        )}
        {round && size && (
          <>
            <div className="crop-disc-hole" aria-hidden="true" style={{ width: size.width * LABEL_INNER_RATIO, height: size.height * LABEL_INNER_RATIO }} />
            <div className="crop-disc-rim" aria-hidden="true" style={{ width: size.width * LABEL_OUTER_RATIO, height: size.height * LABEL_OUTER_RATIO }} />
          </>
        )}
        {round && guide && <GuideLine />}
      </div>

      <p className="crop-guidance">{t(round ? 'packaging.cropper.guidanceDisc' : 'packaging.cropper.guidanceLocked')}</p>

      <div className="crop-control">
        <span>{t('packaging.cropper.zoom')}</span>
        <PreciseRange label={t('packaging.cropper.zoom')} value={zoom} min={1} max={MAX_ZOOM} step={0.01} decimals={2} unit="×" onChange={setZoom} />
      </div>
      <div className="crop-control">
        <span>{t('packaging.cropper.rotation')}</span>
        <PreciseRange label={t('packaging.cropper.rotation')} value={rotation} min={-180} max={180} step={1} decimals={0} unit="°" onChange={rotate} />
        <TurnButtons onTurn={(by) => rotate(rotation + by)} />
      </div>
      {round && (
        <label className="crop-guide-toggle">
          <input
            type="checkbox"
            checked={guide}
            onChange={(e) => {
              setGuide(e.target.checked)
              localStorage.setItem(GUIDE_KEY, e.target.checked ? '1' : '0')
            }}
          />
          {t('packaging.cropper.guide')}
        </label>
      )}
      {error && (
        <p className="crop-error" role="alert">
          {error}
        </p>
      )}
      <div className="crop-actions">
        <button
          type="button"
          className="btn ghost sm"
          onClick={() => {
            setCrop({ x: 0, y: 0 })
            setZoom(1)
            setRotation(0)
            setError('')
          }}
        >
          {t('packaging.cropper.resetCrop')}
        </button>
        <div>
          <button type="button" className="btn" onClick={() => onComplete(null)}>
            {t('packaging.cropper.cancelUpload')}
          </button>
          <button type="button" className="btn primary crop-apply" disabled={!ready} onClick={apply}>
            {t('packaging.cropper.applyCrop')}
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}

/** A level line across the picture, to turn a disc's print straight by. Only its grip takes the pointer: the picture is still moved through the rest. */
function GuideLine() {
  const t = useT()
  const [at, setAt] = useState(0.5)
  const [dragging, setDragging] = useState(false)
  const move = (to: number) => setAt(Math.max(0, Math.min(1, to)))
  const label = t('packaging.cropper.guideMove')
  return (
    <div className="crop-guide" style={{ top: `${at * 100}%` }}>
      <i
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(at * 1000) / 10}
        title={label}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          e.currentTarget.focus({ preventScroll: true })
          e.currentTarget.setPointerCapture(e.pointerId)
          setDragging(true)
        }}
        onPointerMove={(e) => {
          if (!dragging) return
          const stage = e.currentTarget.closest('.crop-stage')!.getBoundingClientRect()
          move((e.clientY - stage.top) / stage.height)
        }}
        onPointerUp={() => setDragging(false)}
        onLostPointerCapture={() => setDragging(false)}
        onKeyDown={(e) => {
          const by = { ArrowUp: -1, ArrowDown: 1 }[e.key]
          if (!by) return
          e.preventDefault()
          move(at + by * (e.shiftKey ? 0.02 : 0.002))
        }}
      />
    </div>
  )
}

export function TurnButtons({ onTurn }: { onTurn: (by: 90 | -90) => void }) {
  const t = useT()
  return (
    <>
      {([-90, 90] as const).map((by) => {
        const label = t(by < 0 ? 'packaging.cropper.rotateLeft90' : 'packaging.cropper.rotateRight90')
        return (
          <button key={by} type="button" className="icon-btn sm crop-rotate" aria-label={label} title={label} onClick={() => onTurn(by)}>
            {by < 0 ? <RotateCcw size={15} /> : <RotateCw size={15} />}
          </button>
        )
      })}
    </>
  )
}
