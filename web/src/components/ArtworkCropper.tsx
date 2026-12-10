import { RotateCcw, RotateCw, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Cropper, { type Area, type Size } from 'react-easy-crop'
import 'react-easy-crop/react-easy-crop.css'
import { clampSpineWidthMm, getCaseThicknessMm, MAX_SPINE_WIDTH_MM, MIN_SPINE_WIDTH_MM, SPINE_HEIGHT_MM } from '../packaging/album'
import { cropArtwork, getArtworkCrop, getRotatedSize, getSpineCrop, type ArtworkCrop, type ArtworkCropResult } from '../packaging/cropArtwork'
import { LABEL_INNER_RATIO, LABEL_OUTER_RATIO } from '../packaging/disc'
import { getObiDimensions, getObiLayout } from '../packaging/obi'
import type { Album, ObiDimensions } from '../packaging/types'
import { ObiSizeControls } from './ObiSizeControls'
import { PreciseRange } from './PreciseRange'
import './cropper.css'

export interface CropRequest {
  source: string
  profile: ArtworkCrop
  /** spine: the width (mm) is chosen while cropping */
  resizeWidth?: boolean
  /** OBI: front/back flap widths are chosen while cropping */
  obi?: Pick<Album, 'discs' | 'caseThicknessMm' | 'obiDimensions'>
  name: string
  /** position in a batch (booklet pages) */
  current?: number
  total?: number
}

export function ArtworkCropper({
  source,
  profile,
  resizeWidth = false,
  obi,
  name,
  current = 1,
  total = 1,
  onComplete,
}: CropRequest & {
  onComplete: (result: ArtworkCropResult | null) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const image = useRef<HTMLImageElement | null>(null)
  const area = useRef<Area | null>(null)
  const areaPercent = useRef<Area | null>(null)
  // 调侧封宽度时，若裁剪框贴着图片左/右边缘，就保持贴边，只往另一侧伸缩。
  // 'center' 表示按中心伸缩，但仍把框限制在图片内；null 表示当前没有在调宽度。
  const anchor = useRef<'left' | 'right' | 'center' | null>(null)
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [size, setSize] = useState<Size | null>(null)
  const [baseSize, setBaseSize] = useState<Size | null>(null)
  const [mediaSize, setMediaSize] = useState<Size | null>(null)
  const defaultWidthMm = clampSpineWidthMm((profile.width / profile.height) * SPINE_HEIGHT_MM)
  const [widthMm, setWidthMm] = useState(defaultWidthMm)
  const [obiDimensions, setObiDimensions] = useState<ObiDimensions | undefined>(obi?.obiDimensions)
  const [error, setError] = useState('')
  const obiAlbum = obi ? { ...obi, obiDimensions } : undefined
  const obiLayout = obiAlbum ? getObiLayout(obiAlbum) : undefined
  const activeProfile = resizeWidth ? getSpineCrop(widthMm) : obiAlbum ? getArtworkCrop('obi', obiAlbum) : profile
  const cropSize = resizeWidth && baseSize ? { width: (baseSize.width * widthMm) / defaultWidthMm, height: baseSize.height } : undefined
  const rotatedMediaSize = mediaSize ? getRotatedSize(mediaSize.width, mediaSize.height, rotation) : null
  const minZoom =
    resizeWidth && size && rotatedMediaSize
      ? Math.max(1, Math.round(Math.max(size.width / rotatedMediaSize.width, size.height / rotatedMediaSize.height) * 100000) / 100000)
      : 1
  const maxZoom = Math.max(3, minZoom * 3)
  useEffect(() => {
    setZoom((value) => Math.min(maxZoom, Math.max(value, minZoom)))
  }, [minZoom, maxZoom])
  useLayoutEffect(() => {
    if (!anchor.current || !size || !rotatedMediaSize) return
    // react-easy-crop 的 crop.x 是图片中心相对裁剪框中心的偏移。
    const slack = Math.max(0, (rotatedMediaSize.width * zoom - size.width) / 2)
    const side = anchor.current
    setCrop((previous) => {
      const x = side === 'left' ? slack : side === 'right' ? -slack : Math.min(slack, Math.max(-slack, previous.x))
      return Math.abs(previous.x - x) < 0.01 ? previous : { ...previous, x }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size?.width, zoom, rotatedMediaSize?.width])
  function changeSpineWidth(value: number) {
    const percent = areaPercent.current
    const left = !!percent && percent.x <= 0.05
    const right = !!percent && percent.x + percent.width >= 99.95
    // 两边都贴（图片比框窄）或都不贴时，仍按中心伸缩。
    anchor.current = left === right ? 'center' : left ? 'left' : 'right'
    setWidthMm(clampSpineWidthMm(value))
  }
  useEffect(() => {
    const element = dialog.current!
    if (!element.open) element.showModal()
    setOpen(true)
    return () => {
      if (element.open) element.close()
    }
  }, [])
  function apply() {
    if (!image.current || !area.current) return
    try {
      onComplete({
        source: cropArtwork(image.current, area.current, activeProfile, rotation),
        ...(resizeWidth ? { spineWidthMm: widthMm } : {}),
        ...(obiAlbum ? { obiDimensions: getObiDimensions({ obiDimensions }) } : {}),
      })
    } catch {
      setError('无法裁剪此图片，请重试或选择其他图片。')
    }
  }
  function rotate(value: number) {
    setRotation(((((Math.round(value) + 180) % 360) + 360) % 360) - 180)
  }

  return createPortal(
    <dialog
      ref={dialog}
      className={`artwork-cropper${obi ? ' has-obi-controls' : ''}`}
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
          <h2 id="crop-title">裁剪图片</h2>
          <p title={name}>{name}</p>
        </div>
        <button type="button" className="icon-btn sm" aria-label="关闭裁剪窗口" onClick={() => onComplete(null)}>
          <X size={18} />
        </button>
      </header>
      <div className="crop-information">
        <span className="chip">
          {resizeWidth
            ? `宽度范围 ${MIN_SPINE_WIDTH_MM}–${MAX_SPINE_WIDTH_MM} mm`
            : obiLayout
              ? `OBI 尺寸 ${((obiLayout.width * SPINE_HEIGHT_MM) / 300).toFixed(1)} × ${((obiLayout.height * SPINE_HEIGHT_MM) / 300).toFixed(1)} mm`
              : profile.round
                ? '盘面印刷区 Ø23–116 mm'
                : `固定比例 ${profile.width}:${profile.height}`}
        </span>
        {total > 1 && (
          <span className="chip accent" role="status">
            第 {current} 张，共 {total} 张
          </span>
        )}
      </div>
      <div className="crop-stage">
        {open && (
          <Cropper
            image={source}
            crop={crop}
            zoom={zoom}
            rotation={rotation}
            aspect={activeProfile.width / activeProfile.height}
            cropSize={cropSize}
            minZoom={minZoom}
            maxZoom={maxZoom}
            cropShape={profile.round ? 'round' : 'rect'}
            showGrid={!profile.round}
            disableAutomaticStylesInjection
            keyboardStep={10}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onInteractionStart={() => {
              anchor.current = null
            }}
            onRotationChange={rotate}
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
            mediaProps={{
              alt: '待裁剪图片',
              onError: () => {
                setReady(false)
                setError('无法裁剪此图片，请重试或选择其他图片。')
              },
            }}
            cropperProps={{ 'aria-label': '调整裁剪位置' }}
          />
        )}
        {/* 实物盘面只在 23–116 mm 之间印刷：中心和外缘一圈保持透明。 */}
        {profile.round && size && (
          <div className="crop-disc-hole" aria-hidden="true" style={{ width: size.width * LABEL_INNER_RATIO, height: size.height * LABEL_INNER_RATIO }} />
        )}
        {profile.round && size && (
          <div className="crop-disc-rim" aria-hidden="true" style={{ width: size.width * LABEL_OUTER_RATIO, height: size.height * LABEL_OUTER_RATIO }} />
        )}
        {obiLayout && size && (
          <div className="crop-obi-folds" aria-hidden="true" style={{ width: size.width, height: size.height }}>
            <span style={{ left: `${(obiLayout.backWidth / obiLayout.width) * 100}%` }} />
            <span style={{ left: `${((obiLayout.backWidth + obiLayout.depth) / obiLayout.width) * 100}%` }} />
            <div className="crop-obi-panel" style={{ left: 0, width: `${(obiLayout.backWidth / obiLayout.width) * 100}%` }}>
              背面
            </div>
            <div className="crop-obi-panel" style={{ left: `${(obiLayout.backWidth / obiLayout.width) * 100}%`, width: `${(obiLayout.depth / obiLayout.width) * 100}%` }}>
              侧面
            </div>
            <div
              className="crop-obi-panel"
              style={{ left: `${((obiLayout.backWidth + obiLayout.depth) / obiLayout.width) * 100}%`, width: `${(obiLayout.frontWidth / obiLayout.width) * 100}%` }}
            >
              正面
            </div>
          </div>
        )}
      </div>
      <p className="crop-guidance">
        {resizeWidth
          ? '拖动图片调整位置，用下方滑块设置内侧脊纸宽度。左右脊纸取较窄值，较宽图片会从两侧等量自动裁窄，外盒厚度不变。'
          : obiLayout
            ? '从左到右依次为背面、侧面、正面。调整正面和背面宽度，让虚线折痕对准扫描图。纸带高 121 mm，略矮于 125 mm 的外壳；侧面与 10.4 mm 外壳厚度一致。'
            : '拖动图片或使用方向键调整位置，缩放以选择裁剪范围。比例保持固定。'}
      </p>
      {resizeWidth && (
        <div className="crop-control">
          <span>侧封宽度（mm）</span>
          <PreciseRange
            label="侧封宽度（mm）"
            value={widthMm}
            min={MIN_SPINE_WIDTH_MM}
            max={MAX_SPINE_WIDTH_MM}
            step={0.1}
            decimals={1}
            unit=" mm"
            onChange={changeSpineWidth}
          />
        </div>
      )}
      {obiAlbum && (
        <ObiSizeControls dimensions={obiDimensions} thicknessMm={getCaseThicknessMm(obiAlbum)} disabled={!ready} onChange={setObiDimensions} />
      )}
      <div className="crop-control">
        <span>缩放</span>
        <PreciseRange label="缩放" value={zoom} min={minZoom} max={maxZoom} step={0.01} decimals={2} unit="×" onChange={setZoom} />
      </div>
      <div className="crop-control crop-rotation">
        <span>旋转</span>
        <PreciseRange label="旋转" value={rotation} min={-180} max={180} step={1} decimals={0} unit="°" onChange={rotate} />
        <button type="button" className="icon-btn sm crop-rotate" aria-label="向左旋转 90°" title="向左旋转 90°" onClick={() => rotate(rotation - 90)}>
          <RotateCcw size={15} />
        </button>
        <button type="button" className="icon-btn sm crop-rotate" aria-label="向右旋转 90°" title="向右旋转 90°" onClick={() => rotate(rotation + 90)}>
          <RotateCw size={15} />
        </button>
      </div>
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
            anchor.current = null
            setWidthMm(defaultWidthMm)
            setObiDimensions(obi?.obiDimensions)
            setCrop({ x: 0, y: 0 })
            setZoom(1)
            setRotation(0)
            setError('')
          }}
        >
          重置裁剪
        </button>
        <div>
          <button type="button" className="btn" onClick={() => onComplete(null)}>
            {total > 1 ? '跳过这张' : '取消上传'}
          </button>
          <button type="button" className="btn primary crop-apply" disabled={!ready} onClick={apply}>
            使用裁剪结果
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
