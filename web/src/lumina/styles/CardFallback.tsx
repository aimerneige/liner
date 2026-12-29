import { LineText } from '../components/LineText'
import { Tr } from '../components/Tr'
import { seekToLine, type StyleProps } from './common'
import { useCue, useFitPhrase } from './cue'
import './cardFallback.css'

/** Keep the current lyric usable even when the GPU context is unavailable. */
export function CardFallback({ lyrics, settings, prism }: Pick<StyleProps, 'lyrics' | 'settings'> & { prism?: boolean }) {
  const { line } = useCue(lyrics)
  const ref = useFitPhrase<HTMLButtonElement>(line, settings)
  if (!line) return null
  return (
    <div className="lyr-fallback">
      {prism && <div className="pr-fb-gem" aria-hidden />}
      <div className="lyr-fb-area">
        <button ref={ref} className="lyr-fb-line" onClick={() => seekToLine(line)}>
          <LineText words={line.words} pangu={settings.pangu} />
          {line.background && <LineText words={line.background.words} pangu={settings.pangu} />}
          {settings.showRoman && line.romanization && <span className="lyr-roman">{line.romanization}</span>}
          {settings.showTranslation && line.translation && <Tr as="span">{line.translation}</Tr>}
        </button>
      </div>
    </div>
  )
}
