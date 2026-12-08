import { memo, type CSSProperties } from 'react'
import type { Word } from '../lyrics/types'
import { isCJK, langAttr, detectLang } from '../lyrics/text'

interface Props {
  words: Word[]
  text?: string
  className?: string
  pangu?: boolean
  /** split each word into per-character spans with data-c (for staggered effects) */
  chars?: boolean
  style?: CSSProperties
}

const lastChar = (s: string) => {
  const a = Array.from(s.trimEnd())
  return a[a.length - 1] ?? ''
}

/**
 * Renders a lyric line as word spans `[data-w]` (progress written by paintWords).
 * Spaces are emitted as real text between spans so browser line-breaking works
 * naturally for Latin, while CJK tokens remain individually breakable.
 * Optionally adds a spacing class at CJK↔Latin boundaries (pangu-style).
 */
function LineTextImpl({ words, className, pangu = true, chars = false, style, text }: Props) {
  const lang = langAttr(detectLang(text ?? words.map((w) => w.text).join('')))
  return (
    <span className={'lt ' + (className ?? '')} lang={lang} style={style}>
      {words.map((w, i) => {
        const core = w.text.replace(/\s+$/, '')
        const trailing = w.text.length !== core.length
        const prev = words[i - 1]
        let gap = false
        if (pangu && prev && !/\s$/.test(prev.text)) {
          const a = lastChar(prev.text)
          const b = core[0] ?? ''
          gap = (isCJK(a) && /[A-Za-z0-9]/.test(b)) || (/[A-Za-z0-9]/.test(a) && isCJK(b))
        }
        const dur = Math.max(0.05, w.end - w.start)
        return (
          <span key={i}>
            <span
              data-w={i}
              className={'w' + (gap ? ' gap' : '') + (dur > 1.1 && core.length < 8 ? ' long' : '')}
              style={{ '--d': dur.toFixed(2), '--i': i } as CSSProperties}
            >
              {chars
                ? Array.from(core).map((c, j) => (
                    <span key={j} className="c" style={{ '--j': j } as CSSProperties} data-c={c}>
                      {c}
                    </span>
                  ))
                : core}
            </span>
            {trailing ? ' ' : ''}
          </span>
        )
      })}
    </span>
  )
}

export const LineText = memo(LineTextImpl)
