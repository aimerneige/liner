import { afterEach, expect, test, vi } from 'vitest'
import type { Me } from '../api/client'
import { useUI } from './ui'

afterEach(() => vi.unstubAllGlobals())

const answer = async (res: () => Promise<Response>) => {
  vi.stubGlobal('fetch', vi.fn(res))
  useUI.setState({ me: undefined, unreachable: false })
  await useUI.getState().checkSession()
  const { me, unreachable } = useUI.getState()
  return { me, unreachable }
}

test('only the end of a session ends it once logged in', async () => {
  const later = async (res: () => Promise<Response>) => {
    vi.stubGlobal('fetch', vi.fn(res))
    useUI.setState({ me: { username: 'admin' } as Me, unreachable: false, offline: false })
    await useUI.getState().checkSession()
    const { me, unreachable, offline } = useUI.getState()
    return [me?.username, unreachable, offline]
  }
  expect(await later(() => Promise.reject(new TypeError('offline')))).toEqual(['admin', true, false])
  expect(await later(async () => new Response('slow down', { status: 429 }))).toEqual(['admin', false, false])
  expect(await later(async () => Response.json({ error: 'log in' }, { status: 401 }))).toEqual([undefined, false, false])
})

test('a server that does not answer is no reason to log in again', async () => {
  expect(await answer(() => Promise.reject(new TypeError('offline')))).toEqual({ me: undefined, unreachable: true })
  expect(await answer(async () => new Response('bad gateway', { status: 502 }))).toEqual({ me: undefined, unreachable: true })
  expect(await answer(async () => Response.json({ error: 'log in' }, { status: 401 }))).toEqual({ me: null, unreachable: false })
  expect(await answer(async () => Response.json({ username: 'admin' }))).toEqual({ me: { username: 'admin' }, unreachable: false })
})
