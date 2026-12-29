import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { engine } from '../core/engine'
import { lineWords } from '../core/text'
import { LineText } from './LineText'

function mountLine() {
  const el = document.createElement('div')
  const root = createRoot(el)
  const subscribe = vi.spyOn(engine, 'subscribe').mockImplementation(() => () => {})
  const tick = (t: number) => subscribe.mock.calls.at(-1)![0]({ t, dt: 0.016, now: t * 1000 })
  return {
    render: (props: React.ComponentProps<typeof LineText>) => flushSync(() => root.render(<LineText {...props} />)),
    states: () => Array.from(el.querySelectorAll<HTMLElement>('.w'), (w) => w.dataset.s),
    tick, subscribe, el, root,
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  engine.time = 0
})

describe('LineText', () => {
  it('paints the current frame immediately and follows backward seeks', () => {
    const { el, render, states, tick, root } = mountLine()
    const words = [{ text: '夜', start: 1, end: 2 }, { text: '空', start: 2, end: 4 }]
    engine.time = 3
    render({ words })
    expect(states()).toEqual(['2', '1'])
    expect(el.querySelectorAll<HTMLElement>('.w')[1].style.getPropertyValue('--p')).toBe('0.5')
    tick(4)
    expect(states()).toEqual(['2', '2'])
    tick(1.2)
    expect(states()).toEqual(['1', '0'])
    root.unmount()
  })

  it('releases the clock when a line leaves focus and paints plain LRC as a unit', () => {
    const { render, subscribe, states, tick, root } = mountLine()
    const words = lineWords('星空', 2)
    const off = vi.fn()
    subscribe.mockReturnValue(off)
    render({ words, sync: false })
    expect(subscribe).not.toHaveBeenCalled()
    render({ words })
    tick(1.9)
    expect(states()).toEqual(['0', '0'])
    tick(2)
    expect(states()).toEqual(['2', '2'])
    render({ words, sync: false })
    expect(off).toHaveBeenCalledOnce()
    root.unmount()
  })

  it('keeps leading spaces outside the highlighted word without adding a mixed-script gap', () => {
    const { el, render, root } = mountLine()
    render({ words: [{ text: '夜', start: 0, end: 1 }, { text: ' sky', start: 1, end: 2 }] })
    expect(el.textContent).toBe('夜 sky')
    expect(el.querySelector('[data-w="1"]')?.textContent).toBe('sky')
    expect(el.querySelector('.gap')).toBeNull()
    root.unmount()
  })

  it('preserves grapheme clusters and resets the word nodes on lyric replacement', () => {
    const { el, render, states, tick, root } = mountLine()
    render({ words: lineWords('é🎙️', 0), chars: true })
    expect(Array.from(el.querySelectorAll('.c'), (c) => c.textContent)).toEqual(['é', '🎙️'])
    render({ words: lineWords('下一首', 4), chars: true })
    tick(4)
    expect(states()).toEqual(['2', '2', '2'])
    root.unmount()
  })
})
