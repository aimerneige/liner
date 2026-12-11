import { useT } from '../i18n'
import { THICKNESS_PRESETS } from '../packaging/album'
import { getThicknessPresetLabel } from '../packaging/labels'
import { getObiDimensions, OBI_DIMENSION_LIMITS } from '../packaging/obi'
import type { CaseType, ObiDimensions } from '../packaging/types'
import { PreciseRange } from './PreciseRange'

export function ObiSizeControls({
  dimensions,
  caseType,
  thicknessMm,
  syncCaseThickness,
  onSyncCaseThicknessChange,
  onFitImageTotalWidth,
  disabled,
  onChange,
}: {
  dimensions: ObiDimensions | undefined
  caseType?: CaseType
  thicknessMm: number
  syncCaseThickness?: boolean
  onSyncCaseThicknessChange?: (on: boolean) => void
  onFitImageTotalWidth?: () => void
  disabled: boolean
  onChange: (dimensions: ObiDimensions | undefined) => void
}) {
  const t = useT()
  const values = getObiDimensions({ obiDimensions: dimensions, caseType, caseThicknessMm: thicknessMm })
  const setField = (key: keyof Required<ObiDimensions>, value: number) => {
    onChange({ ...values, [key]: Math.round(value * 10) / 10 })
  }
  const slider = (
    key: keyof typeof OBI_DIMENSION_LIMITS,
    label: string,
  ) => (
    <div className="obi-size-field">
      <span>{label}</span>
      <PreciseRange
        label={label}
        value={Math.round(values[key] * 10) / 10}
        min={OBI_DIMENSION_LIMITS[key].min}
        max={OBI_DIMENSION_LIMITS[key].max}
        step={0.1}
        decimals={1}
        unit=" mm"
        disabled={disabled}
        onChange={(v) => setField(key, v)}
      />
    </div>
  )
  return (
    <fieldset className="obi-size-controls" disabled={disabled}>
      <legend>{t('packaging.cropper.obiLegend')}</legend>
      <div className="obi-size-presets">
        <span className="faint">{t('packaging.cropper.obiQuickThickness')}</span>
        {THICKNESS_PRESETS.slice(0, 7).map((p) => {
          const info = getThicknessPresetLabel(p.id, t)
          return (
            <button
              key={p.id}
              type="button"
              className={'crop-preset-chip' + (Math.abs(values.spineWidthMm - p.mm) < 0.15 ? ' on' : '')}
              title={info.hint}
              onClick={() => setField('spineWidthMm', p.mm)}
            >
              {info.label}
            </button>
          )
        })}
        {onFitImageTotalWidth && (
          <button type="button" className="crop-preset-chip accent" onClick={onFitImageTotalWidth}>
            {t('packaging.cropper.obiFitWidth')}
          </button>
        )}
      </div>

      {/* 与裁剪框里的折痕顺序一致：背面、侧面（自由可调！）、正面。 */}
      {slider('backWidthMm', t('packaging.cropper.obiBackFlap'))}
      {slider('spineWidthMm', t('packaging.cropper.obiSpine'))}
      {slider('frontWidthMm', t('packaging.cropper.obiFrontFlap'))}

      <div className="obi-size-bottom">
        <div className="obi-height-ctl">
          <span>{t('packaging.cropper.obiHeight')}</span>
          <button
            type="button"
            className={'crop-preset-chip' + (Math.abs(values.heightMm - 121) < 0.2 ? ' on' : '')}
            onClick={() => setField('heightMm', 121)}
          >
            {t('packaging.cropper.obiHeightJewel')}
          </button>
          <button
            type="button"
            className={'crop-preset-chip' + (Math.abs(values.heightMm - 125) < 0.2 ? ' on' : '')}
            onClick={() => setField('heightMm', 125)}
          >
            {t('packaging.cropper.obiHeightDigipak')}
          </button>
          <input
            type="number"
            className="obi-height-input"
            min={OBI_DIMENSION_LIMITS.heightMm.min}
            max={OBI_DIMENSION_LIMITS.heightMm.max}
            step={0.5}
            value={Math.round(values.heightMm * 10) / 10}
            aria-label={t('packaging.cropper.obiHeightAria')}
            onChange={(e) => {
              const v = Number(e.target.value)
              if (Number.isFinite(v)) setField('heightMm', Math.max(60, Math.min(125, v)))
            }}
          />
          <small className="faint">mm</small>
        </div>

        {onSyncCaseThicknessChange && (
          <label className="crop-sync-toggle">
            <input
              type="checkbox"
              checked={!!syncCaseThickness}
              onChange={(e) => onSyncCaseThicknessChange(e.target.checked)}
            />
            <span>{t('packaging.cropper.obiSyncThickness', { mm: values.spineWidthMm.toFixed(1) })}</span>
          </label>
        )}

        <button type="button" className="btn ghost sm obi-size-reset" onClick={() => onChange(undefined)}>
          {t('packaging.cropper.restoreDefault')}
        </button>
      </div>
    </fieldset>
  )
}
