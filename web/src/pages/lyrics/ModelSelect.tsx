import { Select } from '../../components/Select'
import { useT } from '../../i18n'
import { currentLLM, llmLabel, pickLLM, useLLMs } from '../../lyrics/models'

/** Which LLM to ask for now; nothing while there is only one. */
export function ModelSelect({ disabled }: { disabled?: boolean }) {
  const t = useT()
  const state = useLLMs()
  const models = state.llm?.models ?? []
  if (models.length < 2) return null
  const current = models.find((m) => m.id === currentLLM(state))
  return (
    <Select<string>
      value={current?.id ?? ''}
      display={current && llmLabel(current, models)}
      aria-label={t('settings.llm.model')}
      title={t('settings.llm.model')}
      disabled={disabled}
      onChange={pickLLM}
      options={models.map((m) => {
        const text = llmLabel(m, models)
        return { value: m.id, text, label: m.id === state.llm?.default ? `${text} · ${t('settings.llm.default')}` : text }
      })}
    />
  )
}
