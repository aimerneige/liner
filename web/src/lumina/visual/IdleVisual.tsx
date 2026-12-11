import { useRef } from 'react'
import { useFrame } from '../core/hooks'
import { engine } from '../core/engine'
import type { IdleVisual as Mode } from '../core/store'
import type { Palette } from '../core/types'
import { Spectrogram } from './Spectrogram'
import { Spectrum } from './Spectrum'

/** Audio visual shown in place of lyrics. */
export function IdleVisual({ mode, palette }: { mode: Mode; palette: Palette }) {
  const core = useRef<HTMLDivElement>(null)
  useFrame(() => {
    core.current?.style.setProperty('--beat', engine.beat.toFixed(3))
    core.current?.style.setProperty('--bass', engine.bass.toFixed(3))
  })
  if (mode === 'off') return null
  const a = palette.vibrant
  const b = palette.light
  return (
    <div className={'idle-visual iv-' + mode}>
      {mode === 'spectrogram' && <Spectrogram colors={[palette.dark, a, b, '#ffffff']} />}
      {mode === 'radial' && (
        <>
          <Spectrum variant="radial" bars={120} color={a} color2={b} inner={0.52} gain={1.1} />
          <div className="iv-core" ref={core} style={{ background: `radial-gradient(circle, ${b}, ${a} 60%, transparent 72%)` }} />
        </>
      )}
      {mode === 'bars' && <Spectrum variant="mirror" bars={72} color={a} color2={b} gain={1.15} />}
      {mode === 'wave' && <Spectrum variant="wave" color={b} gain={1.3} />}
    </div>
  )
}
