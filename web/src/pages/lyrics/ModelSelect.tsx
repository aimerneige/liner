import { Select } from '../../components/Select'
import { useT } from '../../i18n'
import { batchLLMs, currentLLM, llmLabel, pickLLM, useLLMs } from '../../lyrics/models'

/** Which LLM to ask for now; nothing while there is only one. For a `batch` of songs, all of them can share the work. */
export function ModelSelect({ disabled, batch }: { disabled?: boolean; batch?: boolean }) {
  const t = useT()
  const state = useLLMs()
  const models = state.llm?.models ?? []
  if (models.length < 2) return null
  const shared = batch ? batchLLMs(state) : []
  const current = shared.length > 1 ? undefined : models.find((m) => m.id === (batch ? shared[0] : currentLLM(state)))
  return (
    <Select<string>
      value={current?.id ?? ''}
      display={current ? llmLabel(current, models) : t('lyrics.ai.allModels')}
      aria-label={t('settings.llm.model')}
      title={t('settings.llm.model')}
      disabled={disabled}
      onChange={batch ? (id) => useLLMs.setState({ batch: id || undefined }) : pickLLM}
      options={[...(batch ? [{ value: '', text: t('lyrics.ai.allModels'), label: t('lyrics.ai.allModels') }] : []), ...models.map((m) => {
        const text = llmLabel(m, models)
        return { value: m.id, text, label: m.id === state.llm?.default ? `${text} · ${t('settings.llm.default')}` : text }
      })]}
    />
  )
}
