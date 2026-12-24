import { useEffect } from 'react'
import { create } from 'zustand'
import { api, type LLMModel, type LLMSettings } from '../api/client'

// The LLMs an administrator saved, and the one chosen for now while working on
// lyrics. The choice lasts until the page is reloaded or the default changes.
// Work on a whole album has its own choice, `batch`: all of them unless one is chosen.
export const useLLMs = create<{ llm?: LLMSettings; picked?: string; batch?: string }>(() => ({}))

export const pickLLM = (id: string) => useLLMs.setState({ picked: id })

/** what the server says there is now */
export const setLLMs = (llm: LLMSettings) =>
  useLLMs.setState((s) => ({ llm, picked: s.llm && s.llm.default !== llm.default ? undefined : s.picked }))

/** id of the LLM to ask: the one chosen, else the default */
export const currentLLM = ({ llm, picked } = useLLMs.getState()): string | undefined =>
  (llm?.models.some((m) => m.id === picked) ? picked : llm?.default) || undefined

/** ids of the LLMs that share the work on an album */
export const batchLLMs = ({ llm, batch } = useLLMs.getState()): string[] => {
  const ids = llm?.models.map((m) => m.id) ?? []
  return batch && ids.includes(batch) ? [batch] : ids
}

/** how many songs an LLM works on at once, like the server's own limit */
export const llmConcurrency = (id: string) => useLLMs.getState().llm?.models.find((m) => m.id === id)?.concurrency ?? 1

/** reads the LLMs again whenever a page that offers them opens */
export function useLoadLLMs() {
  useEffect(() => {
    api.settings().then((s) => setLLMs(s.llm), () => {
      if (!useLLMs.getState().llm) setLLMs({ ready: false, default: '', models: [] })
    })
  }, [])
}

export const llmHost = (m: LLMModel) => {
  try {
    return new URL(m.endpoint).host
  } catch {
    return m.endpoint
  }
}

/** the model's name, with its host where two share the name */
export const llmLabel = (m: LLMModel, all: readonly LLMModel[]) =>
  all.some((o) => o.id !== m.id && o.model === m.model) ? `${m.model} · ${llmHost(m)}` : m.model
