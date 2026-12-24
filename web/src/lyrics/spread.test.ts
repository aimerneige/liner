import { expect, it } from 'vitest'
import { spread } from './spread'

const tick = () => new Promise((ok) => setTimeout(ok))

it('gives nine songs to three models at once, and the next to the one that is free', async () => {
  const running: [number, string, () => void][] = []
  const settled: number[] = []
  const all = spread([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], ['a', 'b', 'c'], () => 3, {
    run: (n, m) => new Promise((ok) => running.push([n, m, ok])),
    settled: (n) => settled.push(n),
  })
  expect(running.map(([n, m]) => n + m).join(' ')).toBe('1a 2b 3c 4a 5b 6c 7a 8b 9c')
  running[4][2]()
  await tick()
  expect(running.at(-1)!.slice(0, 2)).toEqual([10, 'b'])
  running.forEach(([, , ok]) => ok())
  await all
  expect(settled).toHaveLength(10)
})

it('gives each model as many as it takes', async () => {
  const count = { a: 0, b: 0 }
  await spread([1, 2, 3, 4, 5, 6, 7, 8], ['a', 'b'] as const, (m) => ({ a: 1, b: 4 })[m], {
    run: async (_, m) => {
      if (++count[m] > { a: 1, b: 4 }[m]) throw new Error('too many')
      await tick()
      count[m]--
    },
    settled: (_, e) => expect(e).toBeUndefined(),
  })
  expect.assertions(8)
})

it('hands a failed song to the other models, and gives up when all failed', async () => {
  const tried: string[] = []
  const settled: string[] = []
  await spread(['x', 'y', 'z'], ['bad', 'good'], () => 1, {
    run: async (s, m) => {
      tried.push(s + ' ' + m)
      if (m === 'bad' || s === 'z') throw new Error(s === 'y' ? 'final' : 'again')
    },
    settled: (s, e) => settled.push(s + (e ? ' failed' : '')),
    retry: (e) => (e as Error).message === 'again',
  })
  expect(tried).toContain('x good')
  expect(tried.filter((t) => t.startsWith('z')).sort()).toEqual(['z bad', 'z good'])
  expect(settled).toContain('x')
  expect(settled).toContain('z failed')
  expect(settled).toHaveLength(3)
})

it('starts nothing more once stopped', async () => {
  let stop = false
  const settled: number[] = []
  await spread([1, 2, 3], ['a', 'b'], () => 1, {
    run: async (n) => {
      stop = true
      if (n === 1) throw new Error('failed')
    },
    settled: (n) => settled.push(n),
    retry: () => true,
    stopped: () => stop,
  })
  expect(settled).toEqual([1])
})
