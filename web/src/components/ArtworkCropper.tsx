import { Columns3, Maximize, RotateCcw, RotateCw, Scissors, X } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Cropper, { type Area, type Size } from 'react-easy-crop'
import 'react-easy-crop/react-easy-crop.css'
import {
  clampCaseThicknessMm,
  clampSpineWidthMm,
  getCaseSpec,
  getCaseThicknessMm,
  getSpineHeightMm,
  MAX_SPINE_WIDTH_MM,
  MIN_SPINE_WIDTH_MM,
  THICKNESS_PRESETS,
} from '../packaging/album'
import {
  cropArtwork,
  detectSpineWidthMm,
  estimateUnfoldedFolds,
  getArtworkCrop,
  getRotatedSize,
  getSpineCrop,
  isWideUnfoldedScan,
  reduceRatio,
  sliceUnfoldedArtwork,
  type ArtworkCrop,
  type ArtworkCropResult,
  type ArtworkKind,
  type UnfoldedSheetMode,
} from '../packaging/cropArtwork'
import { useT } from '../i18n'
import { LABEL_INNER_RATIO, LABEL_OUTER_RATIO } from '../packaging/disc'
import { getThicknessPresetLabel } from '../packaging/labels'
import { getObiDimensions, getObiLayout, OBI_DIMENSION_LIMITS } from '../packaging/obi'
import type { Album, ObiDimensions } from '../packaging/types'
import { ObiSizeControls } from './ObiSizeControls'
import { PreciseRange } from './PreciseRange'
import './cropper.css'

export type CropAlbumContext = Pick<Album, 'caseType' | 'discs' | 'caseThicknessMm' | 'spineWidthMm' | 'obiDimensions'>

export interface CropRequest {
  source: string
  profile: ArtworkCrop
  kind?: ArtworkKind
  /** keep the ratio of `profile`: no packaging ratios, no padding (avatars, artist pictures) */
  lockAspect?: boolean
  /** spine: the width (mm) is chosen while cropping */
  resizeWidth?: boolean
  /** album packaging context for caseType, thickness, spine height */
  albumContext?: CropAlbumContext
  /** OBI: front/back/spine widths & height are chosen while cropping */
  obi?: CropAlbumContext
  /** open directly in unfolded 3-panel sheet splitter mode */
  unfoldedMode?: UnfoldedSheetMode
  /** whether switching to unfolded 3-panel splitter is allowed */
  allowUnfolded?: boolean
  name: string
  /** position in a batch (booklet pages) */
  current?: number
  total?: number
}

export function ArtworkCropper({
  source,
  profile,
  kind,
  lockAspect = false,
  resizeWidth = false,
  albumContext,
  obi,
  unfoldedMode: initialUnfolded,
  allowUnfolded = false,
  name,
  current = 1,
  total = 1,
  onComplete,
}: CropRequest & {
  onComplete: (result: ArtworkCropResult | null) => void
}) {
  const t = useT()
  const ctx = obi ?? albumContext ?? {}
  const spec = getCaseSpec(ctx)
  const spineHeightMm = getSpineHeightMm(ctx)
  const initialCaseThickness = getCaseThicknessMm(ctx)

  const dialog = useRef<HTMLDialogElement>(null)
  const stageEl = useRef<HTMLDivElement>(null)
  const image = useRef<HTMLImageElement | null>(null)
  const area = useRef<Area | null>(null)
  const areaPercent = useRef<Area | null>(null)
  const anchor = useRef<'left' | 'right' | 'center' | null>(null)
  const userTouchedWidth = useRef(false)

  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  const [stageBox, setStageBox] = useState<Size | null>(null)
  const [naturalSize, setNaturalSize] = useState<Size | null>(null)
  const [crop, setCrop] = useState({ x: 0, y: 0 })
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [size, setSize] = useState<Size | null>(null)
  const [mediaSize, setMediaSize] = useState<Size | null>(null)

  const defaultWidthMm = clampSpineWidthMm((profile.width / profile.height) * spineHeightMm)
  const [widthMm, setWidthMm] = useState(defaultWidthMm)
  const [syncThickness, setSyncThickness] = useState(() => !spec.hasPlasticShell)
  const [obiDimensions, setObiDimensions] = useState<ObiDimensions | undefined>(obi?.obiDimensions)
  const [obiSyncThickness, setObiSyncThickness] = useState(true)

  // Flexible aspect & padding controls for standard rectangular slots (cover/back/inside/page)
  const [customProfile, setCustomProfile] = useState<ArtworkCrop | null>(null)
  const [allowPadding, setAllowPadding] = useState(false)

  // Unfolded 3-panel sheet splitter mode
  const [unfolded, setUnfolded] = useState<UnfoldedSheetMode | null>(initialUnfolded ?? null)
  const [folds, setFolds] = useState<[number, number]>([0.043, 0.957])
  const [symmetricFolds, setSymmetricFolds] = useState(true)

  const [error, setError] = useState('')

  // Measure crop stage container for stable pixel-to-mm sizing across all thicknesses (2–60 mm)
  useLayoutEffect(() => {
    const el = stageEl.current
    if (!el) return
    const update = () => {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) setStageBox({ width: r.width, height: r.height })
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [open, unfolded, obi])

  const rotatedNatural = useMemo(
    () => (naturalSize ? getRotatedSize(naturalSize.width, naturalSize.height, rotation) : null),
    [naturalSize, rotation],
  )

  const detectedSpineMm = useMemo(
    () => (rotatedNatural ? detectSpineWidthMm(rotatedNatural.width, rotatedNatural.height, spineHeightMm) : null),
    [rotatedNatural, spineHeightMm],
  )

  const wideScanDetected = useMemo(
    () => (rotatedNatural ? isWideUnfoldedScan(rotatedNatural.width, rotatedNatural.height) : false),
    [rotatedNatural],
  )

  // Auto-adapt spine width when opening a pre-cropped vertical spine strip (unless album already had an explicit spineWidthMm)
  useEffect(() => {
    if (!resizeWidth || unfolded || userTouchedWidth.current || detectedSpineMm === null) return
    if (ctx.spineWidthMm === undefined) {
      setWidthMm(detectedSpineMm)
      if (!spec.hasPlasticShell || detectedSpineMm > initialCaseThickness) {
        setSyncThickness(true)
      }
    }
  }, [resizeWidth, unfolded, detectedSpineMm, ctx.spineWidthMm, spec.hasPlasticShell, initialCaseThickness])

  // Initialize unfolded fold lines when entering unfolded mode or once image dimensions arrive
  useEffect(() => {
    if (!unfolded) return
    const sheetAspect = rotatedNatural ? rotatedNatural.width / rotatedNatural.height : unfolded === 'inlay' ? 151 / 118 : 288 / 125
    setFolds(estimateUnfoldedFolds(unfolded, sheetAspect))
  }, [unfolded, rotatedNatural])

  const obiAlbum = obi && !unfolded ? { ...obi, obiDimensions } : undefined
  const obiLayout = obiAlbum ? getObiLayout(obiAlbum) : undefined
  const obiDims = obiAlbum ? getObiDimensions(obiAlbum) : undefined

  const unfoldedProfile = useMemo(() => {
    if (!unfolded) return null
    if (rotatedNatural && rotatedNatural.width > 0 && rotatedNatural.height > 0) {
      return reduceRatio(Math.round(rotatedNatural.width), Math.round(rotatedNatural.height))
    }
    return unfolded === 'inlay' ? reduceRatio(151, 118) : reduceRatio(288, 125)
  }, [unfolded, rotatedNatural])

  const activeProfile: ArtworkCrop = unfoldedProfile
    ? unfoldedProfile
    : resizeWidth
      ? getSpineCrop(widthMm, spineHeightMm)
      : obiAlbum
        ? getArtworkCrop('obi', obiAlbum)
        : customProfile ?? profile

  // Explicit cropSize for spine resizing so any thickness (2–60 mm) fits cleanly inside the stage
  const cropSize = useMemo<Size | undefined>(() => {
    if (!resizeWidth || unfolded || !stageBox) return undefined
    const availW = Math.max(80, stageBox.width - 40)
    const availH = Math.max(80, stageBox.height - 24)
    const aspect = widthMm / spineHeightMm
    const h = Math.min(availH, availW / Math.max(0.01, aspect))
    return { width: Math.max(8, Math.round(h * aspect)), height: Math.max(40, Math.round(h)) }
  }, [resizeWidth, unfolded, stageBox, widthMm, spineHeightMm])

  const rotatedMediaSize = mediaSize ? getRotatedSize(mediaSize.width, mediaSize.height, rotation) : null
  const baseMinZoom =
    resizeWidth && !unfolded && size && rotatedMediaSize
      ? Math.max(1, Math.round(Math.max(size.width / rotatedMediaSize.width, size.height / rotatedMediaSize.height) * 100000) / 100000)
      : 1
  const minZoom = allowPadding && !resizeWidth && !obiAlbum && !unfolded ? 0.45 : baseMinZoom
  // Expanded zoom ceiling (up to 24×) so narrow spines can be cropped accurately out of high-res full scans
  const maxZoom = Math.max(20, minZoom * 16)

  useEffect(() => {
    setZoom((value) => Math.min(maxZoom, Math.max(value, minZoom)))
  }, [minZoom, maxZoom])

  useLayoutEffect(() => {
    if (!anchor.current || !size || !rotatedMediaSize) return
    const slack = Math.max(0, (rotatedMediaSize.width * zoom - size.width) / 2)
    const side = anchor.current
    setCrop((previous) => {
      const x = side === 'left' ? slack : side === 'right' ? -slack : Math.min(slack, Math.max(-slack, previous.x))
      return Math.abs(previous.x - x) < 0.01 ? previous : { ...previous, x }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size?.width, zoom, rotatedMediaSize?.width])

  function changeSpineWidth(value: number, pinAnchor?: 'left' | 'right' | 'center') {
    userTouchedWidth.current = true
    if (pinAnchor) {
      anchor.current = pinAnchor
    } else {
      const percent = areaPercent.current
      const left = !!percent && percent.x <= 0.05
      const right = !!percent && percent.x + percent.width >= 99.95
      anchor.current = left === right ? 'center' : left ? 'left' : 'right'
    }
    const next = clampSpineWidthMm(value)
    setWidthMm(next)
    if (!spec.hasPlasticShell || next > initialCaseThickness) {
      setSyncThickness(true)
    }
  }

  // Interactive left/right edge drag handle on spine crop box
  function startSpineEdgeDrag(e: React.PointerEvent<HTMLDivElement>, edge: 'left' | 'right') {
    e.preventDefault()
    e.stopPropagation()
    const boxH = cropSize?.height ?? size?.height ?? 300
    const pxPerMm = Math.max(1, boxH / spineHeightMm)
    const startX = e.clientX
    const startMm = widthMm
    // Dragging right edge pins the left edge; dragging left edge pins the right edge
    const pin: 'left' | 'right' = edge === 'right' ? 'left' : 'right'
    const target = e.currentTarget
    try {
      target.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX
      const deltaMm = (edge === 'right' ? dx : -dx) / pxPerMm
      changeSpineWidth(startMm + deltaMm, pin)
    }
    const onUp = (ev: PointerEvent) => {
      try {
        if (target.hasPointerCapture(ev.pointerId)) target.releasePointerCapture(ev.pointerId)
      } catch {
        /* ignore */
      }
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  // Interactive fold line drag on OBI or Unfolded Sheet Splitter
  function startFoldDrag(e: React.PointerEvent<HTMLDivElement>, which: 0 | 1) {
    e.preventDefault()
    e.stopPropagation()
    if (!size || size.width <= 0) return
    const boxW = size.width
    const startX = e.clientX
    const target = e.currentTarget
    try {
      target.setPointerCapture(e.pointerId)
    } catch {
      /* ignore */
    }

    if (unfolded) {
      const startFolds: [number, number] = [...folds]
      const onMove = (ev: PointerEvent) => {
        const dRatio = (ev.clientX - startX) / boxW
        if (symmetricFolds) {
          const raw = which === 0 ? startFolds[0] + dRatio : 1 - (startFolds[1] + dRatio)
          const clamped = Math.max(0.015, Math.min(0.485, raw))
          setFolds([clamped, 1 - clamped])
        } else if (which === 0) {
          const f0 = Math.max(0.012, Math.min(startFolds[1] - 0.015, startFolds[0] + dRatio))
          setFolds([f0, startFolds[1]])
        } else {
          const f1 = Math.max(startFolds[0] + 0.015, Math.min(0.988, startFolds[1] + dRatio))
          setFolds([startFolds[0], f1])
        }
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
      return
    }

    if (obiDims) {
      const startBack = obiDims.backWidthMm
      const startSpine = obiDims.spineWidthMm
      const startFront = obiDims.frontWidthMm
      const totalMm = startBack + startSpine + startFront
      const onMove = (ev: PointerEvent) => {
        const dMm = ((ev.clientX - startX) / boxW) * totalMm
        if (which === 0) {
          // Move crease between Back and Spine while keeping totalMm constant
          const minBack = OBI_DIMENSION_LIMITS.backWidthMm.min
          const maxBack = Math.min(OBI_DIMENSION_LIMITS.backWidthMm.max, startBack + startSpine - OBI_DIMENSION_LIMITS.spineWidthMm.min)
          const nextBack = Math.round(Math.max(minBack, Math.min(maxBack, startBack + dMm)) * 10) / 10
          const nextSpine = Math.round(Math.max(OBI_DIMENSION_LIMITS.spineWidthMm.min, startBack + startSpine - nextBack) * 10) / 10
          setObiDimensions({ ...obiDims, backWidthMm: nextBack, spineWidthMm: nextSpine })
        } else {
          // Move crease between Spine and Front while keeping totalMm constant
          const minSpine = OBI_DIMENSION_LIMITS.spineWidthMm.min
          const maxSpine = Math.min(OBI_DIMENSION_LIMITS.spineWidthMm.max, startSpine + startFront - OBI_DIMENSION_LIMITS.frontWidthMm.min)
          const nextSpine = Math.round(Math.max(minSpine, Math.min(maxSpine, startSpine + dMm)) * 10) / 10
          const nextFront = Math.round(Math.max(OBI_DIMENSION_LIMITS.frontWidthMm.min, startSpine + startFront - nextSpine) * 10) / 10
          setObiDimensions({ ...obiDims, spineWidthMm: nextSpine, frontWidthMm: nextFront })
        }
      }
      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onUp)
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onUp)
    }
  }

  function fitObiToImage() {
    if (!rotatedNatural || !obiDims) return
    const imgTotalMm = (rotatedNatural.width / rotatedNatural.height) * obiDims.heightMm
    const spineMm = Math.min(obiDims.spineWidthMm, Math.max(2, imgTotalMm * 0.45))
    const rem = Math.max(15, imgTotalMm - spineMm)
    const curFlaps = Math.max(1, obiDims.backWidthMm + obiDims.frontWidthMm)
    const nextBack = Math.round(
      Math.max(OBI_DIMENSION_LIMITS.backWidthMm.min, Math.min(OBI_DIMENSION_LIMITS.backWidthMm.max, rem * (obiDims.backWidthMm / curFlaps))) * 10,
    ) / 10
    const nextFront = Math.round(
      Math.max(OBI_DIMENSION_LIMITS.frontWidthMm.min, Math.min(OBI_DIMENSION_LIMITS.frontWidthMm.max, rem - nextBack)) * 10,
    ) / 10
    setObiDimensions({
      ...obiDims,
      spineWidthMm: Math.round(spineMm * 10) / 10,
      backWidthMm: nextBack,
      frontWidthMm: nextFront,
    })
    setCrop({ x: 0, y: 0 })
    setZoom(1)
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
      if (unfolded) {
        const sliced = sliceUnfoldedArtwork(image.current, area.current, folds, unfolded, rotation)
        onComplete({
          source: sliced.back,
          spineWidthMm: sliced.spineWidthMm,
          caseThicknessMm: sliced.caseThicknessMm,
          unfolded: sliced,
        })
        return
      }
      const syncedCaseMm =
        resizeWidth && syncThickness
          ? clampCaseThicknessMm(widthMm)
          : obiAlbum && obiSyncThickness && obiDims
            ? clampCaseThicknessMm(obiDims.spineWidthMm)
            : undefined

      onComplete({
        source: cropArtwork(image.current, area.current, activeProfile, rotation, allowPadding ? { background: '#0d0e13' } : undefined),
        ...(resizeWidth ? { spineWidthMm: widthMm } : {}),
        ...(syncedCaseMm !== undefined ? { caseThicknessMm: syncedCaseMm } : {}),
        ...(obiAlbum ? { obiDimensions: getObiDimensions(obiAlbum) } : {}),
      })
    } catch {
      setError(t('packaging.cropper.errorFailed'))
    }
  }

  function rotate(value: number) {
    setRotation(((((Math.round(value) + 180) % 360) + 360) % 360) - 180)
  }

  // Live physical readout for Unfolded Sheet Splitter
  const unfoldedStats = useMemo(() => {
    if (!unfolded || !area.current || area.current.height <= 0) return null
    const refH = unfolded === 'inlay' ? 118 : 125
    const totalMm = (area.current.width / area.current.height) * refH
    const leftMm = totalMm * folds[0]
    const midMm = totalMm * (folds[1] - folds[0])
    const rightMm = totalMm * (1 - folds[1])
    return { leftMm, midMm, rightMm }
  }, [unfolded, folds, size, zoom, rotation])

  const showAspectBar = !unfolded && !resizeWidth && !obiAlbum && !profile.round
  const canSwitchUnfolded =
    (allowUnfolded || kind === 'back' || kind === 'spine' || kind === 'rightSpine' || kind === 'cover') && total === 1

  return createPortal(
    <dialog
      ref={dialog}
      className={`artwork-cropper cropper${obi || unfolded ? ' has-obi-controls' : ''}`}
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
          <h2 id="crop-title">{unfolded ? t('packaging.cropper.titleUnfolded') : t('packaging.cropper.title')}</h2>
          <p title={name}>{name}</p>
        </div>
        <div className="crop-head-actions">
          {canSwitchUnfolded && !obi && (
            <button
              type="button"
              className={'btn sm ' + (unfolded ? 'primary' : wideScanDetected ? 'accent-outline' : 'ghost')}
              onClick={() => {
                setUnfolded((cur) => (cur ? null : spec.hasPlasticShell ? 'inlay' : 'jacket'))
                setCrop({ x: 0, y: 0 })
                setZoom(1)
              }}
            >
              <Columns3 size={14} />
              {unfolded
                ? t('packaging.cropper.backToSingle')
                : wideScanDetected
                  ? t('packaging.cropper.detectedUnfolded')
                  : t('packaging.cropper.splitUnfolded')}
            </button>
          )}
          <button type="button" className="icon-btn sm" aria-label={t('packaging.cropper.closeAria')} onClick={() => onComplete(null)}>
            <X size={18} />
          </button>
        </div>
      </header>

      {unfolded ? (
        <div className="crop-unfolded-bar">
          <div className="crop-preset-row">
            {(
              [
                ['inlay', 'packaging.cropper.modeInlay'],
                ['jacket', 'packaging.cropper.modeJacket'],
                ['jacket_rev', 'packaging.cropper.modeJacketRev'],
              ] as const
            ).map(([m, labelKey]) => (
              <button
                key={m}
                type="button"
                className={'crop-preset-chip' + (unfolded === m ? ' on' : '')}
                onClick={() => setUnfolded(m)}
              >
                {t(labelKey)}
              </button>
            ))}
          </div>
          <label className="crop-sync-toggle">
            <input
              type="checkbox"
              checked={symmetricFolds}
              onChange={(e) => {
                const on = e.target.checked
                setSymmetricFolds(on)
                if (on) {
                  const avg = Math.max(0.015, Math.min(0.485, (folds[0] + (1 - folds[1])) / 2))
                  setFolds([avg, 1 - avg])
                }
              }}
            />
            <span>{t('packaging.cropper.symmetricLock')}</span>
          </label>
        </div>
      ) : lockAspect ? null : (
        <div className="crop-information">
          <span className="chip">
            {resizeWidth
              ? t('packaging.cropper.infoSpine', {
                  width: widthMm.toFixed(1),
                  height: spineHeightMm,
                  min: MIN_SPINE_WIDTH_MM,
                  max: MAX_SPINE_WIDTH_MM,
                })
              : obiLayout && obiDims
                ? t('packaging.cropper.infoObi', {
                    total: (obiDims.backWidthMm + obiDims.spineWidthMm + obiDims.frontWidthMm).toFixed(1),
                    height: obiDims.heightMm.toFixed(1),
                    spine: obiDims.spineWidthMm.toFixed(1),
                  })
                : profile.round
                  ? t('packaging.cropper.infoDisc')
                  : t('packaging.cropper.infoRatio', { w: activeProfile.width, h: activeProfile.height })}
          </span>
          {showAspectBar && (
            <div className="crop-preset-row">
              <button
                type="button"
                className={'crop-preset-chip' + (!customProfile ? ' on' : '')}
                onClick={() => setCustomProfile(null)}
              >
                {t('packaging.cropper.presetDefault')}
              </button>
              <button
                type="button"
                className={'crop-preset-chip' + (customProfile?.width === 1 && customProfile.height === 1 ? ' on' : '')}
                onClick={() => setCustomProfile({ width: 1, height: 1, round: false })}
              >
                {t('packaging.cropper.presetSquare')}
              </button>
              <button
                type="button"
                className={'crop-preset-chip' + (customProfile?.width === 28 && customProfile.height === 25 ? ' on' : '')}
                onClick={() => setCustomProfile(reduceRatio(140, 125))}
              >
                {t('packaging.cropper.presetDigipak')}
              </button>
              <button
                type="button"
                className={'crop-preset-chip' + (customProfile?.width === 69 && customProfile.height === 59 ? ' on' : '')}
                onClick={() => setCustomProfile(reduceRatio(138, 118))}
              >
                {t('packaging.cropper.presetBack')}
              </button>
              {rotatedNatural && (
                <button
                  type="button"
                  className="crop-preset-chip"
                  onClick={() => setCustomProfile(reduceRatio(rotatedNatural.width, rotatedNatural.height))}
                >
                  {t('packaging.cropper.presetOriginal')}
                </button>
              )}
              <button
                type="button"
                className={'crop-preset-chip' + (allowPadding ? ' on' : '')}
                onClick={() => {
                  const next = !allowPadding
                  setAllowPadding(next)
                  if (!next && zoom < 1) setZoom(1)
                }}
                title={t('packaging.cropper.allowPaddingTitle')}
              >
                <Maximize size={11} /> {t('packaging.cropper.allowPadding')}
              </button>
            </div>
          )}
          {total > 1 && (
            <span className="chip accent" role="status">
              {t('packaging.cropper.batchProgress', { current, total })}
            </span>
          )}
        </div>
      )}

      <div ref={stageEl} className="crop-stage">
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
            restrictPosition={!allowPadding || resizeWidth || !!obiAlbum || !!unfolded}
            cropShape={profile.round && !unfolded ? 'round' : 'rect'}
            showGrid={!profile.round && !obiLayout && !unfolded}
            disableAutomaticStylesInjection
            keyboardStep={10}
            onCropChange={setCrop}
            onZoomChange={setZoom}
            onInteractionStart={() => {
              anchor.current = null
            }}
            onRotationChange={rotate}
            setMediaSize={setMediaSize}
            onMediaLoaded={(ms) => {
              setNaturalSize({ width: ms.naturalWidth, height: ms.naturalHeight })
            }}
            onCropSizeChange={(next) => {
              setSize(next)
            }}
            onCropAreaChange={(percent, pixels) => {
              areaPercent.current = percent
              area.current = pixels
              setReady(pixels.width > 0 && pixels.height > 0)
            }}
            setImageRef={(ref) => {
              image.current = ref.current
              if (ref.current && ref.current.naturalWidth > 0 && !naturalSize) {
                setNaturalSize({ width: ref.current.naturalWidth, height: ref.current.naturalHeight })
              }
            }}
            mediaProps={{
              alt: t('packaging.cropper.imageAlt'),
              onLoad: (e) => {
                const img = e.currentTarget as HTMLImageElement
                if (img.naturalWidth > 0) setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight })
              },
              onError: () => {
                setReady(false)
                setError(t('packaging.cropper.errorFailed'))
              },
            }}
            cropperProps={{ 'aria-label': t('packaging.cropper.cropAreaAria') }}
          />
        )}

        {/* Disc hole & rim guides */}
        {profile.round && !unfolded && size && (
          <div className="crop-disc-hole" aria-hidden="true" style={{ width: size.width * LABEL_INNER_RATIO, height: size.height * LABEL_INNER_RATIO }} />
        )}
        {profile.round && !unfolded && size && (
          <div className="crop-disc-rim" aria-hidden="true" style={{ width: size.width * LABEL_OUTER_RATIO, height: size.height * LABEL_OUTER_RATIO }} />
        )}

        {/* Interactive left & right edge drag handles for variable-width spine cropping */}
        {resizeWidth && !unfolded && (cropSize ?? size) && (
          <div
            className="crop-spine-overlay"
            style={{ width: (cropSize ?? size)!.width, height: (cropSize ?? size)!.height }}
          >
            <div
              className="crop-edge-handle left"
              role="separator"
              aria-label={t('packaging.cropper.dragLeftSpineAria')}
              title={t('packaging.cropper.dragSpineTitle')}
              onPointerDown={(e) => startSpineEdgeDrag(e, 'left')}
            >
              <i />
            </div>
            <div
              className="crop-edge-handle right"
              role="separator"
              aria-label={t('packaging.cropper.dragRightSpineAria')}
              title={t('packaging.cropper.dragSpineTitle')}
              onPointerDown={(e) => startSpineEdgeDrag(e, 'right')}
            >
              <i />
            </div>
          </div>
        )}

        {/* OBI interactive draggable fold lines */}
        {obiLayout && obiDims && !unfolded && size && (
          <div className="crop-obi-folds" style={{ width: size.width, height: size.height }}>
            <div
              className="crop-fold-handle"
              style={{ left: `${(obiLayout.backWidth / obiLayout.width) * 100}%` }}
              title={t('packaging.cropper.dragObiBackFold')}
              onPointerDown={(e) => startFoldDrag(e, 0)}
            >
              <i />
            </div>
            <div
              className="crop-fold-handle"
              style={{ left: `${((obiLayout.backWidth + obiLayout.depth) / obiLayout.width) * 100}%` }}
              title={t('packaging.cropper.dragObiFrontFold')}
              onPointerDown={(e) => startFoldDrag(e, 1)}
            >
              <i />
            </div>
            <div className="crop-obi-panel" style={{ left: 0, width: `${(obiLayout.backWidth / obiLayout.width) * 100}%` }}>
              {t('packaging.cropper.panelBack')} {obiDims.backWidthMm.toFixed(1)}
            </div>
            <div
              className="crop-obi-panel"
              style={{ left: `${(obiLayout.backWidth / obiLayout.width) * 100}%`, width: `${(obiLayout.depth / obiLayout.width) * 100}%` }}
            >
              {t('packaging.cropper.panelSide')} {obiDims.spineWidthMm.toFixed(1)}
            </div>
            <div
              className="crop-obi-panel"
              style={{
                left: `${((obiLayout.backWidth + obiLayout.depth) / obiLayout.width) * 100}%`,
                width: `${(obiLayout.frontWidth / obiLayout.width) * 100}%`,
              }}
            >
              {t('packaging.cropper.panelFront')} {obiDims.frontWidthMm.toFixed(1)}
            </div>
          </div>
        )}

        {/* Unfolded 3-panel sheet interactive draggable fold lines */}
        {unfolded && size && (
          <div className="crop-obi-folds is-unfolded" style={{ width: size.width, height: size.height }}>
            <div
              className="crop-fold-handle"
              style={{ left: `${folds[0] * 100}%` }}
              title={t('packaging.cropper.dragFold1')}
              onPointerDown={(e) => startFoldDrag(e, 0)}
            >
              <i />
            </div>
            <div
              className="crop-fold-handle"
              style={{ left: `${folds[1] * 100}%` }}
              title={t('packaging.cropper.dragFold2')}
              onPointerDown={(e) => startFoldDrag(e, 1)}
            >
              <i />
            </div>
            <div className="crop-obi-panel" style={{ left: 0, width: `${folds[0] * 100}%` }}>
              {unfolded === 'inlay'
                ? t('packaging.cropper.panelLeftSpine')
                : unfolded === 'jacket'
                  ? t('packaging.cropper.panelBack')
                  : t('packaging.cropper.panelCover')}
              {unfoldedStats ? ` ${unfoldedStats.leftMm.toFixed(1)}mm` : ''}
            </div>
            <div className="crop-obi-panel spine-highlight" style={{ left: `${folds[0] * 100}%`, width: `${(folds[1] - folds[0]) * 100}%` }}>
              {unfolded === 'inlay' ? t('packaging.cropper.panelBack') : t('packaging.cropper.panelSpine')}
              {unfoldedStats ? ` ${unfoldedStats.midMm.toFixed(1)}mm` : ''}
            </div>
            <div className="crop-obi-panel" style={{ left: `${folds[1] * 100}%`, width: `${(1 - folds[1]) * 100}%` }}>
              {unfolded === 'inlay'
                ? t('packaging.cropper.panelRightSpine')
                : unfolded === 'jacket'
                  ? t('packaging.cropper.panelCover')
                  : t('packaging.cropper.panelBack')}
              {unfoldedStats ? ` ${unfoldedStats.rightMm.toFixed(1)}mm` : ''}
            </div>
          </div>
        )}
      </div>

      <p className="crop-guidance">
        {unfolded
          ? unfolded === 'inlay'
            ? t('packaging.cropper.guidanceInlay')
            : t('packaging.cropper.guidanceJacket')
          : resizeWidth
            ? t('packaging.cropper.guidanceSpine')
            : obiLayout
              ? t('packaging.cropper.guidanceObi')
              : t(lockAspect ? 'packaging.cropper.guidanceLocked' : 'packaging.cropper.guidanceDefault')}
      </p>

      {resizeWidth && !unfolded && (
        <div className="crop-spine-controls">
          <div className="crop-preset-row">
            <span className="faint" style={{ fontSize: 12 }}>
              {t('packaging.cropper.quickSize')}
            </span>
            {detectedSpineMm !== null && (
              <button
                type="button"
                className={'crop-preset-chip accent' + (Math.abs(widthMm - detectedSpineMm) < 0.12 ? ' on' : '')}
                onClick={() => changeSpineWidth(detectedSpineMm, 'center')}
              >
                {t('packaging.cropper.fitOriginal', { mm: detectedSpineMm.toFixed(1) })}
              </button>
            )}
            <button
              type="button"
              className={'crop-preset-chip' + (Math.abs(widthMm - 6.5) < 0.12 ? ' on' : '')}
              onClick={() => changeSpineWidth(6.5)}
              title={t('packaging.cropper.standardSpineTitle')}
            >
              {t('packaging.cropper.standardSpine')}
            </button>
            {THICKNESS_PRESETS.map((p) => {
              const info = getThicknessPresetLabel(p.id, t)
              return (
                <button
                  key={p.id}
                  type="button"
                  className={'crop-preset-chip' + (Math.abs(widthMm - p.mm) < 0.12 ? ' on' : '')}
                  title={info.hint}
                  onClick={() => changeSpineWidth(p.mm)}
                >
                  {info.label}
                </button>
              )
            })}
          </div>

          <div className="crop-control">
            <span>{t('packaging.cropper.spineWidthLabel')}</span>
            <PreciseRange
              label={t('packaging.cropper.spineWidthLabel')}
              value={widthMm}
              min={MIN_SPINE_WIDTH_MM}
              max={MAX_SPINE_WIDTH_MM}
              step={0.1}
              decimals={1}
              unit=" mm"
              onChange={(v) => changeSpineWidth(v)}
            />
          </div>

          <label className="crop-sync-toggle">
            <input type="checkbox" checked={syncThickness} onChange={(e) => setSyncThickness(e.target.checked)} />
            <span>
              {t('packaging.cropper.syncThicknessLabel', { mm: widthMm.toFixed(1) })}
              {spec.hasPlasticShell && widthMm <= 8 && <small className="faint">{t('packaging.cropper.syncThicknessHint')}</small>}
            </span>
          </label>
        </div>
      )}

      {obiAlbum && !unfolded && (
        <ObiSizeControls
          dimensions={obiDimensions}
          caseType={ctx.caseType}
          thicknessMm={initialCaseThickness}
          syncCaseThickness={obiSyncThickness}
          onSyncCaseThicknessChange={setObiSyncThickness}
          onFitImageTotalWidth={rotatedNatural ? fitObiToImage : undefined}
          disabled={!ready}
          onChange={setObiDimensions}
        />
      )}

      <div className="crop-control">
        <span>{t('packaging.cropper.zoom')}</span>
        <PreciseRange label={t('packaging.cropper.zoom')} value={zoom} min={minZoom} max={maxZoom} step={0.01} decimals={2} unit="×" onChange={setZoom} />
      </div>
      <div className="crop-control crop-rotation">
        <span>{t('packaging.cropper.rotation')}</span>
        <PreciseRange label={t('packaging.cropper.rotation')} value={rotation} min={-180} max={180} step={1} decimals={0} unit="°" onChange={rotate} />
        <button
          type="button"
          className="icon-btn sm crop-rotate"
          aria-label={t('packaging.cropper.rotateLeft90')}
          title={t('packaging.cropper.rotateLeft90')}
          onClick={() => rotate(rotation - 90)}
        >
          <RotateCcw size={15} />
        </button>
        <button
          type="button"
          className="icon-btn sm crop-rotate"
          aria-label={t('packaging.cropper.rotateRight90')}
          title={t('packaging.cropper.rotateRight90')}
          onClick={() => rotate(rotation + 90)}
        >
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
            userTouchedWidth.current = false
            setWidthMm(detectedSpineMm && ctx.spineWidthMm === undefined ? detectedSpineMm : defaultWidthMm)
            setObiDimensions(obi?.obiDimensions)
            setCustomProfile(null)
            setAllowPadding(false)
            if (unfolded && rotatedNatural) {
              setFolds(estimateUnfoldedFolds(unfolded, rotatedNatural.width / rotatedNatural.height))
            }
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
            {total > 1 ? t('packaging.cropper.skipImage') : t('packaging.cropper.cancelUpload')}
          </button>
          <button type="button" className="btn primary crop-apply" disabled={!ready} onClick={apply}>
            {unfolded ? (
              <>
                <Scissors size={14} /> {t('packaging.cropper.applyUnfolded')}
              </>
            ) : (
              t('packaging.cropper.applyCrop')
            )}
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  )
}
