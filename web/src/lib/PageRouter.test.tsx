import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { useLocation, useNavigate, type NavigateFunction } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useLeaveGuard } from './leaveGuard'
import { PageRouter } from './PageRouter'

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
let root: Root
let path = ''
let navigate: NavigateFunction
const ask = vi.fn<() => Promise<boolean>>()

function Page(): ReactNode {
  path = useLocation().pathname
  navigate = useNavigate()
  useLeaveGuard(path === '/edit', ask)
  return null
}
const settle = () => act(() => new Promise<void>((ok) => setTimeout(ok, 60)))
const go = async (to: string | number) => {
  await act(async () => void (typeof to === 'number' ? navigate(to) : navigate(to)))
  await settle()
}

beforeEach(async () => {
  ask.mockReset()
  window.history.replaceState(null, '', '/')
  root = createRoot(document.createElement('div'))
  await act(async () => root.render(<PageRouter><Page /></PageRouter>))
  await go('/album')
  await go('/edit')
  expect(ask).not.toHaveBeenCalled()
})
afterEach(() => act(async () => root.unmount()))

it('stays on a page with unsaved work unless the user agrees', async () => {
  ask.mockResolvedValue(false)
  await go('/other')
  expect([path, window.location.pathname]).toEqual(['/edit', '/edit'])
  await go(-1)
  expect([path, window.location.pathname]).toEqual(['/edit', '/edit'])
  expect(ask).toHaveBeenCalledTimes(2)
  ask.mockResolvedValue(true)
  await go(-1)
  expect([path, window.location.pathname]).toEqual(['/album', '/album'])
  // nothing to lose here, and forward still leads back to the editor
  await go(1)
  expect(path).toBe('/edit')
  expect(ask).toHaveBeenCalledTimes(3)
  await go('/other')
  expect(path).toBe('/other')
})

it('does not ask within the page', async () => {
  await go('/edit?tab=text')
  expect(ask).not.toHaveBeenCalled()
  expect(window.location.search).toBe('?tab=text')
})
