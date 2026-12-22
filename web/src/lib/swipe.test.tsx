import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useSwipe } from './mobile'

const actions = { left: vi.fn(), right: vi.fn(), up: vi.fn(), down: vi.fn() }
let handlers: ReturnType<typeof useSwipe>
let unmount = () => {}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const Surface = () => {
    handlers = useSwipe(actions)
    return null
  }
  const root = createRoot(document.createElement('div'))
  act(() => root.render(<Surface />))
  unmount = () => act(() => root.unmount())
})
afterEach(() => {
  unmount()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
})

const pointer = (x: number, y: number, more = {}) =>
  ({ isPrimary: true, button: 0, pointerId: 1, clientX: x, clientY: y, currentTarget: { setPointerCapture() {} }, ...more }) as unknown as React.PointerEvent
const swipe = (dx: number, dy: number, more = {}) => {
  handlers.onPointerDown(pointer(100, 100, more))
  handlers.onPointerUp(pointer(100 + dx, 100 + dy, more))
}
const called = () => Object.entries(actions).flatMap(([name, fn]) => fn.mock.calls.map(() => name))
/** whether the click that follows a gesture is swallowed */
const clickStopped = () => {
  const e = { detail: 1, preventDefault: vi.fn(), stopPropagation: vi.fn() }
  handlers.onClickCapture(e as unknown as React.MouseEvent)
  return e.stopPropagation.mock.calls.length > 0
}

it('follows a clear direction', () => {
  swipe(-60, 10)
  swipe(60, -10)
  swipe(5, -60)
  swipe(0, 60)
  expect(called()).toEqual(['left', 'right', 'up', 'down'])
  expect(clickStopped()).toBe(true)
})

it('ignores short and diagonal moves, other buttons and cancelled gestures', () => {
  swipe(40, 0)
  swipe(60, 60)
  swipe(90, 0, { button: 2 })
  swipe(90, 0, { isPrimary: false })
  handlers.onPointerDown(pointer(0, 0))
  handlers.onPointerCancel()
  handlers.onPointerUp(pointer(90, 0))
  expect(called()).toEqual([])
})

it('leaves a tap alone', () => {
  swipe(3, 2)
  expect(called()).toEqual([])
  expect(clickStopped()).toBe(false)
})
