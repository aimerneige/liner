import { THICKNESS_PRESETS } from '../packaging/album'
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
      <legend>OBI 尺寸与厚度（也可直接拖动画面中的两条虚线折痕）</legend>
      <div className="obi-size-presets">
        <span className="faint">快速厚度：</span>
        {THICKNESS_PRESETS.slice(0, 7).map((p) => (
          <button
            key={p.id}
            type="button"
            className={'crop-preset-chip' + (Math.abs(values.spineWidthMm - p.mm) < 0.15 ? ' on' : '')}
            title={p.hint}
            onClick={() => setField('spineWidthMm', p.mm)}
          >
            {p.label}
          </button>
        ))}
        {onFitImageTotalWidth && (
          <button type="button" className="crop-preset-chip accent" onClick={onFitImageTotalWidth}>
            贴合原图总宽
          </button>
        )}
      </div>

      {/* 与裁剪框里的折痕顺序一致：背面、侧面（自由可调！）、正面。 */}
      {slider('backWidthMm', '后折页宽度（mm）')}
      {slider('spineWidthMm', '侧面 / 盒厚（mm）')}
      {slider('frontWidthMm', '前折页宽度（mm）')}

      <div className="obi-size-bottom">
        <div className="obi-height-ctl">
          <span>纸带高度</span>
          <button
            type="button"
            className={'crop-preset-chip' + (Math.abs(values.heightMm - 121) < 0.2 ? ' on' : '')}
            onClick={() => setField('heightMm', 121)}
          >
            121 mm 宝丽盒
          </button>
          <button
            type="button"
            className={'crop-preset-chip' + (Math.abs(values.heightMm - 125) < 0.2 ? ' on' : '')}
            onClick={() => setField('heightMm', 125)}
          >
            125 mm 纸盒整高
          </button>
          <input
            type="number"
            className="obi-height-input"
            min={OBI_DIMENSION_LIMITS.heightMm.min}
            max={OBI_DIMENSION_LIMITS.heightMm.max}
            step={0.5}
            value={Math.round(values.heightMm * 10) / 10}
            aria-label="OBI 高度（mm）"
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
            <span>同步将专辑盒厚度设为 {values.spineWidthMm.toFixed(1)} mm</span>
          </label>
        )}

        <button type="button" className="btn ghost sm obi-size-reset" onClick={() => onChange(undefined)}>
          恢复默认
        </button>
      </div>
    </fieldset>
  )
}
