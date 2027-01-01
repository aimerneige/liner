import { LLMForm } from './LLMForm'
import { Group } from './parts'
import { useServerSettings } from './serverSettings'

/** The models of the server: those for lyrics, and those that restore scans. */
export function AISection() {
  const { settings, setSettings, pending } = useServerSettings()
  if (!settings) return pending
  return (
    <>
      <Group>
        <LLMForm kind="llm" settings={settings} onSaved={setSettings} />
      </Group>
      <Group>
        <LLMForm kind="images" settings={settings} onSaved={setSettings} />
      </Group>
    </>
  )
}
