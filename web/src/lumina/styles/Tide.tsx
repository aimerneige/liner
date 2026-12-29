import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { LineText } from '../components/LineText'
import { useCue, useFitPhrase } from './cue'
import { NoLyrics, seekToLine, type StyleProps } from './common'
import { createTide } from './tideRenderer'
import './tide.css'
import { Tr } from '../components/Tr'

function Lighthouse() {
  return (
    <div className="td-cape" aria-hidden>
      <div className="td-ray" />
      <svg viewBox="0 0 320 180" fill="#041326">
        <path d="M0 104L30 111 50 117 72 122 78 118 105 117 110 112 132 114 141 121 158 120 165 126 184 129 194 136 210 139 221 149 240 151 257 159 281 163 303 167 308 174 320 180H0Z" />
        <path d="M100 122V99L115 90 128 100V122M124 118L129 54H144L149 119M123 53V49H150V53L144 57H129Z" />
        <path d="M126 34L135 27V20H137V27L147 34V36H126Z" />
        <path
          fill="#ffc87c"
          d="M130 36H143V48H130ZM107 103H110V109H107ZM118 103H121V109H118ZM137 65H140V72H137ZM137 89H140V96H137Z"
        />
        <path
          d="M126 48V37M146 48V37M122 50V43H151V50M64 124L101 113M75 122V115M89 120V111"
          stroke="#041326"
          strokeWidth="1.5"
          fill="none"
        />
      </svg>
      <i />
    </div>
  )
}

export default function Tide({ settings, lyrics, track, accent }: StyleProps) {
  const { line, waiting } = useCue(lyrics)
  const canvas = useRef<HTMLCanvasElement>(null)
  const type = useFitPhrase<HTMLButtonElement>(line, settings, 0.185)
  const caption = useFitPhrase(line, settings)
  const scene = useRef({ settings, accent, start: line?.start })
  scene.current = { settings, accent, start: line?.start }
  const renderer = useRef<ReturnType<typeof createTide>>(undefined)
  const [fallback, setFallback] = useState(false)

  useLayoutEffect(() => {
    const el = canvas.current!
    const sea = createTide(el, scene)
    if (!sea) {
      setFallback(true)
      return
    }
    renderer.current = sea
    const lost = () => {
      sea.dispose()
      renderer.current = undefined
      setFallback(true)
    }
    el.addEventListener('webglcontextlost', lost)
    return () => {
      el.removeEventListener('webglcontextlost', lost)
      renderer.current?.dispose()
      renderer.current = undefined
    }
  }, [])

  useLayoutEffect(() => {
    const main = type.current?.querySelector<HTMLElement>('.td-main')
    const draw = () => renderer.current?.reflect(main)
    const resize = new ResizeObserver((entries) => {
      if (entries.some((entry) => entry.target === canvas.current)) renderer.current?.resize()
      draw()
    })
    resize.observe(canvas.current!)
    if (main) resize.observe(main)
    document.fonts.addEventListener('loadingdone', draw)
    return () => {
      resize.disconnect()
      document.fonts.removeEventListener('loadingdone', draw)
    }
  }, [
    line,
    settings.perf,
    settings.font,
    settings.fontScale,
    settings.weight,
    settings.pangu,
    settings.intensity,
    accent,
  ])

  return (
    <div className="st-tide" style={{ '--td-shade': settings.bgDim, '--td-tint': accent } as CSSProperties}>
      <canvas ref={canvas} hidden={fallback} aria-hidden />
      <Lighthouse />
      <div className="td-shade" />
      {line ? (
        <div key={line.id} className={'td-voice' + (waiting ? ' waiting' : '')}>
          <button className="td-type" ref={type} onClick={() => seekToLine(line)}>
            <LineText className="td-main" text={line.text} words={line.words} pangu={settings.pangu} />
          </button>
          <div className="td-caption-area">
            <div className="td-caption" ref={caption}>
              {line.background && (
                <LineText className="td-backing" words={line.background.words} pangu={settings.pangu} />
              )}
              {settings.showRoman && line.romanization && <div className="td-roman lyr-roman">{line.romanization}</div>}
              {settings.showTranslation && line.translation && <Tr>{line.translation}</Tr>}
            </div>
          </div>
        </div>
      ) : (
        <NoLyrics track={track} />
      )}
    </div>
  )
}
