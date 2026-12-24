import { beforeEach, describe, expect, it } from 'vitest'
import { batchLLMs, currentLLM, llmLabel, pickLLM, setLLMs, useLLMs } from './models'

const a = { id: 'a', endpoint: 'https://one.example/v1', model: 'm', env: false, concurrency: 3 }
const b = { id: 'b', endpoint: 'https://two.example/v1', model: 'm', env: false, concurrency: 3 }
const c = { id: 'c', endpoint: 'https://two.example/v1', model: 'n', env: true, concurrency: 3 }

describe('choosing an LLM', () => {
  beforeEach(() => useLLMs.setState({ llm: undefined, picked: undefined, batch: undefined }))

  it('asks the default until another is chosen, and again once that is gone or the default changes', () => {
    expect(currentLLM()).toBeUndefined()
    setLLMs({ ready: true, default: 'a', models: [a, b, c] })
    expect(currentLLM()).toBe('a')
    pickLLM('b')
    setLLMs({ ready: true, default: 'a', models: [a, b, c] })
    expect(currentLLM()).toBe('b')
    setLLMs({ ready: true, default: 'a', models: [a, c] })
    expect(currentLLM()).toBe('a')
    pickLLM('a')
    setLLMs({ ready: true, default: 'c', models: [a, c] })
    expect(currentLLM()).toBe('c')
    setLLMs({ ready: false, default: '', models: [] })
    expect(currentLLM()).toBeUndefined()
  })

  it('shares an album among all of them unless one is chosen for it', () => {
    expect(batchLLMs()).toEqual([])
    setLLMs({ ready: true, default: 'a', models: [a, b, c] })
    pickLLM('b')
    expect(batchLLMs()).toEqual(['a', 'b', 'c'])
    useLLMs.setState({ batch: 'c' })
    expect(batchLLMs()).toEqual(['c'])
    setLLMs({ ready: true, default: 'a', models: [a, b] })
    expect(batchLLMs()).toEqual(['a', 'b'])
  })

  it('adds the host only to names that are not enough', () => {
    expect([a, b, c].map((m) => llmLabel(m, [a, b, c]))).toEqual(['m · one.example', 'm · two.example', 'n'])
  })
})
