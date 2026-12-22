import { afterEach, expect, it, vi } from 'vitest'
import { t } from '../i18n'
import { api, ApiError, onUnauthorized, setOnForbidden } from './client'

const answer = (status: number, body: string | null = null) => {
  const f = vi.fn().mockResolvedValue(new Response(body, { status }))
  vi.stubGlobal('fetch', f)
  return f
}
const failure = async (p: Promise<unknown>) => {
  const e = await p.then(() => undefined, (e: unknown) => e)
  expect(e).toBeInstanceOf(ApiError)
  return e as ApiError
}
afterEach(() => {
  vi.unstubAllGlobals()
  setOnForbidden(() => {})
})

it('sends JSON and escapes ids', async () => {
  const f = answer(204)
  expect(await api.scrobble('a/b?c', true)).toBeUndefined()
  expect(f.mock.calls[0][0]).toBe('/api/songs/a%2Fb%3Fc/scrobble?submission=true')
  const g = answer(200, '{"songId":"x","kind":"instrumental"}')
  expect(await api.setSongKind('x', 'instrumental')).toEqual({ songId: 'x', kind: 'instrumental' })
  const [, init] = g.mock.calls[0]
  expect(init).toMatchObject({ method: 'PUT', body: '{"kind":"instrumental"}', headers: { 'Content-Type': 'application/json' } })
})

it('tells errors in the language of the interface when it knows them', async () => {
  answer(404, '{"error":"no artist of exactly this name","code":"noExactArtist"}')
  expect(await failure(api.me())).toMatchObject({ status: 404, code: 'noExactArtist', message: t('common.errors.noExactArtist') })
  answer(400, '{"error":"text is required"}')
  expect(await failure(api.me())).toMatchObject({ status: 400, code: undefined, message: 'text is required' })
  answer(502, '<html>Bad gateway')
  expect((await failure(api.me())).message).toBe('HTTP 502')
})

it('tells listeners the session ended, but not for a wrong password', async () => {
  const ended = vi.fn()
  const forbidden = vi.fn()
  const stop = onUnauthorized(ended)
  setOnForbidden(forbidden)
  answer(401)
  await failure(api.login('a', 'b'))
  expect(ended).not.toHaveBeenCalled()
  answer(401)
  await failure(api.me())
  expect(ended).toHaveBeenCalledTimes(1)
  answer(403)
  await failure(api.me())
  expect([ended.mock.calls.length, forbidden.mock.calls.length]).toEqual([1, 1])
  stop()
  answer(401)
  await failure(api.me())
  expect(ended).toHaveBeenCalledTimes(1)
})
