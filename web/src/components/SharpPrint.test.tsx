import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CloseUpContext, SharpPrint, useCloseUp } from './SharpPrint'

const el = document.createElement('div')
let root: ReturnType<typeof createRoot>
/** a picture of 1200 × 1000 on prints of 100 × 100 */
let broken: boolean
const drawn = vi.fn()
function Case({ scale }: { scale: number }) {
  return (
    <CloseUpContext.Provider value={useCloseUp(scale, ['cover'], false)}>
      <SharpPrint src="blob:cover" side="cover" className="jc-cover" />
      <SharpPrint src="blob:back" side="back" className="jc-insert" />
    </CloseUpContext.Provider>
  )
}
const show = (scale: number) => flushSync(() => root.render(<Case scale={scale} />))
const print = (name: string) => el.querySelector<HTMLElement>(`.sharp-print.${name}`)
/** how wide the bitmap over a print is, if it can be seen */
const sharp = (name: string) => (print(name)?.style.visibility === 'visible' ? print(name)!.querySelector('canvas')!.width : 0)

beforeEach(() => {
  broken = false
  vi.stubGlobal('Image', class { src = ''; complete = true; get naturalWidth() { return broken ? 0 : 1200 } naturalHeight = 1000 })
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('')))
  vi.stubGlobal('createImageBitmap', (_: Blob, ...[, , , , size]: [number, number, number, number, ImageBitmapOptions]) =>
    Promise.resolve({ width: size.resizeWidth, height: size.resizeHeight, close: () => {} }))
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(100)
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(100)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ transferFromImageBitmap: drawn } as never)
  vi.useFakeTimers()
  root = createRoot(el)
})
afterEach(() => {
  flushSync(() => root.unmount())
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  drawn.mockClear()
})
const settle = async () => {
  for (let i = 0; i < 12; i++) await vi.advanceTimersByTimeAsync(200)
}

it('covers the prints with as many pixels as they are seen with, and none without originals', async () => {
  show(0)
  await settle()
  expect(print('jc-cover')).toBeNull()

  // what faces the viewer is as sharp as it is large, the rest is ready to be turned to
  show(3)
  await settle()
  expect([sharp('jc-cover'), sharp('jc-insert')]).toEqual([300, 200])

  // off and on again, with pictures that are still the same
  show(0)
  await settle()
  expect(print('jc-cover')).toBeNull()
  show(3)
  await settle()
  expect([sharp('jc-cover'), sharp('jc-insert')]).toEqual([300, 200])
})

it('waits until the case rests, and draws nothing twice', async () => {
  show(1)
  await settle()
  drawn.mockClear()
  for (const scale of [1.2, 1.7, 2.4]) {
    show(scale)
    await vi.advanceTimersByTimeAsync(100)
  }
  expect(drawn).not.toHaveBeenCalled()
  await settle()
  expect(drawn).toHaveBeenCalledTimes(2)
  show(2.5)
  await settle()
  expect(drawn).toHaveBeenCalledTimes(2)
})

it('leaves the print itself to be seen when its picture does not load', async () => {
  broken = true
  show(2)
  await settle()
  expect(sharp('jc-cover')).toBe(0)
})
