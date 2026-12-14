import { memo, useLayoutEffect, useRef, type CSSProperties } from 'react'
import { engine } from '../core/engine'
import { wordProgress } from '../core/hooks'
import type { Word } from '../core/types'
import { isCJK, langAttr, detectLang } from '../core/text'

interface Props {
  words: Word[]
  text?: string
  className?: string
  pangu?: boolean
  /** split each word into per-character spans with data-c (for staggered effects) */
  chars?: boolean
  /** Only the active line needs a clock subscription. */
  sync?: boolean
  style?: CSSProperties
}

const segments = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null
const graphemes = (s: string) => segments ? Array.from(segments.segment(s), (part) => part.segment) : Array.from(s)

const lastChar = (s: string) => {
  const a = Array.from(s.trimEnd())
  return a[a.length - 1] ?? ''
}

/**
 * Renders a lyric line as word spans `[data-w]`.
 * Spaces are emitted as real text between spans so browser line-breaking works
 * naturally for Latin, while CJK tokens remain individually breakable.
 * Optionally adds a spacing class at CJK↔Latin boundaries (pangu-style).
 */
function LineTextImpl({ words, className, pangu = true, chars = false, sync = true, style, text }: Props) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(() => {
    if (!sync || !ref.current) return
    const els = ref.current.querySelectorAll<HTMLElement>('[data-w]')
    const last = new Int16Array(words.length).fill(-1)
    let previousTime = NaN
    const paint = (time: number) => {
      if (previousTime === time) return
      previousTime = time
      for (let i = 0; i < words.length; i++) {
        const p = Math.round(wordProgress(words[i], time) * 1000)
        if (last[i] === p) continue
        last[i] = p
        const el = els[i]
        el.style.setProperty('--p', String(p / 1000))
        const state = p === 0 ? '0' : p === 1000 ? '2' : '1'
        if (el.dataset.s !== state) el.dataset.s = state
      }
    }
    paint(engine.time)
    return engine.subscribe(({ t }) => paint(t))
  }, [sync, words])

  const lang = langAttr(detectLang(text ?? words.map((w) => w.text).join('')))
  return (
    <span ref={ref} className={'lt ' + (className ?? '')} lang={lang} style={style}>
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
              style={{ '--d': dur.toFixed(2), '--i': i, '--order': i / Math.max(1, words.length - 1) } as CSSProperties}
            >
              {chars
                ? graphemes(core).map((c, j) => (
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
