import { motion } from 'motion/react'
import { RotateCcw, RotateCw, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Cropper, { type Area, type Size } from 'react-easy-crop'
import 'react-easy-crop/react-easy-crop.css'
import { clampSpineWidthMm, getCaseThicknessMm, MAX_SPINE_WIDTH_MM, MIN_SPINE_WIDTH_MM, SPINE_HEIGHT_MM } from '../packaging/album'
import { cropArtwork, getArtworkCrop, getRotatedSize, getSpineCrop, type ArtworkCrop, type ArtworkCropResult } from '../packaging/cropArtwork'
import { LABEL_INNER_RATIO, LABEL_OUTER_RATIO } from '../packaging/disc'
import { getObiDimensions, getObiLayout, OBI_DIMENSION_LIMITS } from '../packaging/obi'
import type { Album as PackAlbum, ObiDimensions } from '../packaging/types'
import './cropper.css'

export interface CropRequest {
  source: string
  profile: ArtworkCrop
  /** spine: the width (mm) is chosen while cropping */
  resizeWidth?: boolean
  /** OBI: front/back flap widths are chosen while cropping */
  obi?: Pick<PackAlbum, 'discs' | 'caseThicknessMm' | 'obiDimensions'>
  name: string
  /** position in a batch (booklet pages) */
  current?: number
  total?: number
}

const SCENE_MM = SPINE_HEIGHT_MM / 300

/**
 * Crops an image to the physical shape of the part it is printed on:
 * square cover and booklet pages, 138 × 118 mm back insert, a spine of
 * chosen width, the unfolded OBI strip, or the printable ring of a disc.
 */
export function ArtworkCropper({ source, profile, resizeWidth, obi, name, current, total, onComplete }: CropRequest & {
  onComplete: (result: ArtworkCropResult | null) => void
}) {
  const image = useRef<HTMLImageElement | null>(null)
  const area = useRef<Area | null>(null)
  const areaPercent = useRef<Area | null>(null)
  // When the spine width changes and the crop box touches the image's left
  // or right edge, keep it there and grow towards the other side.
  const anchor = useRef<'left' | 'right' | 'center' | null>(null)
  const [ready, setReady] = useState(false)
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [size, setSize] = useState<Size | null>(null)
  const [baseSize, setBaseSize] = useState<Size | null>(null)
  const [mediaSize, setMediaSize] = useState<Size | null>(null)
  const defaultWidthMm = clampSpineWidthMm((profile.width / profile.height) * SPINE_HEIGHT_MM)
  const [widthMm, setWidthMm] = useState(defaultWidthMm)
  const [obiDims, setObiDims] = useState<ObiDimensions | undefined>(obi?.obiDimensions)
  const [error, setError] = useState('')

  const obiAlbum = obi ? { ...obi, obiDimensions: obiDims } : undefined
  const obiLayout = obiAlbum ? getObiLayout(obiAlbum) : undefined
  const active = resizeWidth ? getSpineCrop(widthMm) : obiAlbum ? getArtworkCrop('obi', obiAlbum) : profile
  const cropSize = resizeWidth && baseSize ? { width: (baseSize.width * widthMm) / defaultWidthMm, height: baseSize.height } : undefined
  const rotated = mediaSize ? getRotatedSize(mediaSize.width, mediaSize.height, rotation) : null
  const minZoom =
    resizeWidth && size && rotated
      ? Math.max(1, Math.round(Math.max(size.width / rotated.width, size.height / rotated.height) * 100000) / 100000)
      : 1
  const maxZoom = Math.max(3, minZoom * 3)

  useEffect(() => setZoom((z) => Math.min(maxZoom, Math.max(z, minZoom))), [minZoom, maxZoom])
  useLayoutEffect(() => {
    if (!anchor.current || !size || !rotated) return
    // react-easy-crop's crop.x is the image centre's offset from the box centre
    const slack = Math.max(0, (rotated.width * zoom - size.width) / 2)
    const side = anchor.current
    setCrop((p) => {
      const x = side === 'left' ? slack : side === 'right' ? -slack : Math.min(slack, Math.max(-slack, p.x))
      return Math.abs(p.x - x) < 0.01 ? p : { ...p, x }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size?.width, zoom, rotated?.width])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation()
        onComplete(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onComplete])

  const changeSpineWidth = (v: number) => {
    const p = areaPercent.current
    const left = !!p && p.x <= 0.05
    const right = !!p && p.x + p.width >= 99.95
    anchor.current = left === right ? 'center' : left ? 'left' : 'right'
    setWidthMm(clampSpineWidthMm(v))
  }
  const rotate = (v: number) => setRotation(((((Math.round(v) + 180) % 360) + 360) % 360) - 180)
  const apply = () => {
    if (!image.current || !area.current) return
    try {
      onComplete({
        source: cropArtwork(image.current, area.current, active, rotation),
        ...(resizeWidth ? { spineWidthMm: widthMm } : {}),
        ...(obiAlbum ? { obiDimensions: getObiDimensions({ obiDimensions: obiDims }) } : {}),
      })
    } catch {
      setError('无法裁剪此图片，请重试或选择其他图片。')
    }
  }
  const reset = () => {
    anchor.current = null
    setWidthMm(defaultWidthMm)
    setObiDims(obi?.obiDimensions)
    setCrop({ x: 0, y: 0 })
    setZoom(1)
    setRotation(0)
    setError('')
  }

  const info = resizeWidth
    ? `侧脊宽度 ${MIN_SPINE_WIDTH_MM}–${MAX_SPINE_WIDTH_MM} mm`
    : obiLayout
      ? `OBI 展开 ${(obiLayout.width * SCENE_MM).toFixed(1)} × ${(obiLayout.height * SCENE_MM).toFixed(1)} mm`
      : profile.round
        ? '盘面印刷区 Ø23–116 mm'
        : profile.width === profile.height
          ? '方形 1:1'
          : profile.width * 118 === profile.height * 138
            ? '138 × 118 mm'
            : `固定比例 ${profile.width}:${profile.height}`
  const guide = resizeWidth
    ? '拖动图片调整位置，用滑块设置侧脊宽度；左右侧脊取较窄的宽度。'
    : obiLayout
      ? '从左到右依次为背面、侧面、正面折页。调整两侧宽度，让虚线折痕对准扫描图。'
      : '拖动图片调整位置，滚轮或滑块缩放。比例按实物固定。'
  const dims = obiAlbum ? getObiDimensions({ obiDimensions: obiDims }) : undefined

  return createPortal(
    <div className="cropper-wrap">
      <motion.div className="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} onClick={() => onComplete(null)} />
      <motion.div
        className="cropper"
        role="dialog"
        aria-modal="true"
        aria-label="裁剪图片"
        initial={{ opacity: 0, scale: 0.96, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 320, damping: 30 }}
      >
        <div className="cr-head">
          <div className="cr-titles">
            <h2>裁剪图片</h2>
            <span className="faint" title={name}>
              {name}
            </span>
          </div>
          <span className="chip">{info}</span>
          {!!total && total > 1 && (
            <span className="chip accent">
              {current} / {total}
            </span>
          )}
          <button className="icon-btn sm" onClick={() => onComplete(null)} aria-label="关闭">
            <X size={18} />
          </button>
        </div>
        <div className="cr-stage">
          <Cropper
            image={source}
            crop={crop}
            zoom={zoom}
            rotation={rotation}
            aspect={active.width / active.height}
            cropSize={cropSize}
            minZoom={minZoom}
            maxZoom={maxZoom}
            cropShape={profile.round ? 'round' : 'rect'}
            showGrid={!profile.round}
            keyboardStep={10}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onRotationChange={rotate}
            onInteractionStart={() => {
              anchor.current = null
            }}
            setMediaSize={setMediaSize}
            onCropSizeChange={(next) => {
              setSize(next)
              if (resizeWidth && !baseSize) setBaseSize(next)
            }}
            onCropAreaChange={(percent, pixels) => {
              areaPercent.current = percent
              area.current = pixels
              setReady(pixels.width > 0 && pixels.height > 0)
            }}
            setImageRef={(ref) => {
              image.current = ref.current
            }}
            mediaProps={{ alt: '待裁剪图片', onError: () => setError('无法将此文件作为图片打开。') }}
          />
          {/* a disc is printed only between Ø23 and Ø116 mm */}
          {profile.round && size && (
            <>
              <div className="cr-disc cr-hole" style={{ width: size.width * LABEL_INNER_RATIO, height: size.height * LABEL_INNER_RATIO }} />
              <div className="cr-disc cr-rim" style={{ width: size.width * LABEL_OUTER_RATIO, height: size.height * LABEL_OUTER_RATIO }} />
            </>
          )}
          {obiLayout && size && (
            <div className="cr-obi" style={{ width: size.width, height: size.height }}>
              {(
                [
                  ['背面', 0, obiLayout.backWidth],
                  ['侧面', obiLayout.backWidth, obiLayout.depth],
                  ['正面', obiLayout.backWidth + obiLayout.depth, obiLayout.frontWidth],
                ] as const
              ).map(([label, x, w]) => (
                <span key={label} style={{ left: `${(x / obiLayout.width) * 100}%`, width: `${(w / obiLayout.width) * 100}%` }}>
                  {label}
                </span>
              ))}
            </div>
          )}
        </div>
        <p className="cr-guide faint">{guide}</p>
        <div className="cr-controls">
          {resizeWidth && (
            <Range label="侧脊宽度" unit="mm" value={widthMm} min={MIN_SPINE_WIDTH_MM} max={MAX_SPINE_WIDTH_MM} step={0.1} digits={1} onChange={changeSpineWidth} />
          )}
          {dims && obiAlbum && (
            <>
              <Range
                label="正面折页"
                unit="mm"
                value={dims.frontWidthMm}
                {...OBI_DIMENSION_LIMITS.frontWidthMm}
                step={0.5}
                digits={1}
                onChange={(v) => setObiDims({ ...dims, frontWidthMm: v })}
              />
              <Range
                label="背面折页"
                unit="mm"
                value={dims.backWidthMm}
                {...OBI_DIMENSION_LIMITS.backWidthMm}
                step={0.5}
                digits={1}
                onChange={(v) => setObiDims({ ...dims, backWidthMm: v })}
              />
              <p className="faint cr-note">纸带高 121 mm，侧面与外盒厚度 {getCaseThicknessMm(obiAlbum)} mm 一致。</p>
            </>
          )}
          <Range label="缩放" unit="×" value={zoom} min={minZoom} max={maxZoom} step={0.01} digits={2} onChange={setZoom} />
          <div className="cr-row">
            <Range label="旋转" unit="°" value={rotation} min={-180} max={180} step={1} digits={0} onChange={rotate} />
            <button className="icon-btn sm" onClick={() => rotate(rotation - 90)} aria-label="向左旋转 90°" title="向左旋转 90°">
              <RotateCcw size={15} />
            </button>
            <button className="icon-btn sm" onClick={() => rotate(rotation + 90)} aria-label="向右旋转 90°" title="向右旋转 90°">
              <RotateCw size={15} />
            </button>
          </div>
        </div>
        {error && <p className="cr-error">{error}</p>}
        <div className="cr-actions">
          <button className="btn ghost sm" onClick={reset}>
            重置
          </button>
          <span className="spacer" />
          <button className="btn" onClick={() => onComplete(null)}>
            {total && total > 1 ? '跳过这张' : '取消'}
          </button>
          <button className="btn primary" onClick={apply} disabled={!ready}>
            使用裁剪结果
          </button>
        </div>
      </motion.div>
    </div>,
    document.body,
  )
}

function Range(p: { label: string; unit: string; value: number; min: number; max: number; step: number; digits: number; onChange: (v: number) => void }) {
  return (
    <label className="cr-range">
      <span>{p.label}</span>
      <input type="range" min={p.min} max={p.max} step={p.step} value={p.value} onChange={(e) => p.onChange(+e.target.value)} />
      <input
        className="input cr-num"
        type="number"
        min={p.min}
        max={p.max}
        step={p.step}
        value={Number(p.value.toFixed(p.digits))}
        onChange={(e) => {
          const v = +e.target.value
          if (Number.isFinite(v)) p.onChange(Math.min(p.max, Math.max(p.min, v)))
        }}
      />
      <em>{p.unit}</em>
    </label>
  )
}
