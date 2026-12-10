import type { ObiDimensions } from '../packaging/types'
import { getObiDimensions, OBI_DIMENSION_LIMITS, OBI_HEIGHT_MM } from '../packaging/obi'
import { PreciseRange } from './PreciseRange'

export function ObiSizeControls({
  dimensions,
  thicknessMm,
  disabled,
  onChange,
}: {
  dimensions: ObiDimensions | undefined
  thicknessMm: number
  disabled: boolean
  onChange: (dimensions: ObiDimensions | undefined) => void
}) {
  const values = getObiDimensions({ obiDimensions: dimensions })
  const slider = (key: keyof typeof OBI_DIMENSION_LIMITS, label: string) => (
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
        onChange={(value) => onChange({ ...values, [key]: value })}
      />
    </div>
  )
  return (
    <fieldset className="obi-size-controls" disabled={disabled}>
      <legend>OBI 尺寸</legend>
      <p>高 {OBI_HEIGHT_MM} mm</p>
      {/* 与裁剪框里的折痕顺序一致：背面、侧面、正面。 */}
      {slider('backWidthMm', '后折页宽度（mm）')}
      <div className="obi-size-field">
        <span>侧面 / 外盒厚度（mm）</span>
        <small className="obi-size-fixed">{thicknessMm.toFixed(1)} mm</small>
        <input type="range" min={thicknessMm} max={thicknessMm} step="0.1" disabled value={thicknessMm} aria-label="侧面 / 外盒厚度（mm）" />
      </div>
      {slider('frontWidthMm', '前折页宽度（mm）')}
      <button type="button" className="btn ghost sm obi-size-reset" onClick={() => onChange(undefined)}>
        恢复标准尺寸
      </button>
    </fieldset>
  )
}
