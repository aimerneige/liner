import { LLMForm } from './LLMForm'
import { Group } from './parts'
import { useServerSettings } from './serverSettings'

/** The language models of the server. */
export function AISection() {
  const { settings, setSettings, pending } = useServerSettings()
  if (!settings) return pending
  return (
    <Group>
      <LLMForm llm={settings.llm} onSaved={setSettings} />
    </Group>
  )
}
