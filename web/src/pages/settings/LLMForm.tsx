import { useId, useState, type FormEvent } from 'react'
import { api, ApiError, type LLMSettings, type ServerSettings } from '../../api/client'
import { useT } from '../../i18n'
import { toast } from '../../store/ui'
import { Row } from './parts'

export const LLM_PRESETS = [
  { name: 'OpenAI', endpoint: 'https://api.openai.com/v1/chat/completions', models: [] as string[] },
  { name: 'DeepSeek', endpoint: 'https://api.deepseek.com/chat/completions', models: ['deepseek-flash', 'deepseek-v4-pro'] },
  // Google's own API; the server adds the model to the address
  { name: 'Gemini', endpoint: 'https://generativelanguage.googleapis.com/v1beta/models', models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest'] },
]

/** The LLM that translates lyrics. The key goes to the server and never comes back. */
export function LLMForm({ llm, onSaved }: { llm: LLMSettings; onSaved: (s: ServerSettings) => void }) {
  const t = useT()
  const modelsId = useId()
  const [endpoint, setEndpoint] = useState(llm.endpoint || LLM_PRESETS[0].endpoint)
  const [model, setModel] = useState(llm.model)
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState<'save' | 'test' | 'clear' | null>(null)
  const [error, setError] = useState('')
  const [result, setResult] = useState('')
  const preset = LLM_PRESETS.find((p) => p.endpoint === endpoint.trim())
  // the saved key works for the saved endpoint only
  const keepsKey = llm.keySet && endpoint.trim() === llm.endpoint
  const changed = endpoint.trim() !== llm.endpoint || model.trim() !== llm.model || !!key

  const act = async (kind: 'save' | 'test' | 'clear', fn: () => Promise<void>) => {
    setBusy(kind)
    setError('')
    setResult('')
    try {
      await fn()
    } catch (e) {
      const code = e instanceof ApiError ? e.code : undefined
      setError(code === 'llmKeyRequired' ? t('settings.llm.keyRequired') : code === 'llmNotConfigured' ? t('lyrics.ai.notConfigured') : (e as Error).message)
    } finally {
      setBusy(null)
    }
  }
  const save = (e: FormEvent) => {
    e.preventDefault()
    void act('save', async () => {
      const s = await api.saveLLM({ endpoint: endpoint.trim(), model: model.trim(), key: key.trim() })
      setKey('')
      onSaved(s)
      toast(t('common.actions.saved'), 'success')
    })
  }
  const test = () => void act('test', async () => {
    const r = await api.testLLM()
    setResult(t('settings.llm.testOk', { reply: r.reply }))
  })
  const clear = () => void act('clear', async () => {
    const s = await api.clearLLM()
    setEndpoint(s.llm.endpoint || LLM_PRESETS[0].endpoint)
    setModel(s.llm.model)
    setKey('')
    onSaved(s)
  })
  const hint = llm.ready
    ? t(llm.saved ? 'settings.llm.fromSettings' : 'settings.llm.fromEnv', { model: llm.model })
    : t('settings.llm.notConfigured')

  return (
    <form onSubmit={save} className="llm-form">
      <Row stacked label={t('settings.llm.title')} hint={hint}>
        <div className="set-inline">
          {LLM_PRESETS.map((p) => (
            <button key={p.name} type="button" className="btn sm" aria-pressed={preset?.name === p.name}
              onClick={() => {
                if (endpoint.trim() === p.endpoint) return
                setEndpoint(p.endpoint)
                setModel(p.models[0] ?? '')
                setKey('')
              }}>
              {p.name}
            </button>
          ))}
        </div>
        <label className="field">
          {t('settings.llm.endpoint')}
          <input className="input" type="url" inputMode="url" spellCheck={false} autoCapitalize="none" autoComplete="off"
            value={endpoint} onChange={(e) => setEndpoint(e.target.value)} />
        </label>
        <div className="set-inline">
          <label className="field">
            {t('settings.llm.model')}
            <input className="input" list={modelsId} spellCheck={false} autoCapitalize="none" autoComplete="off"
              value={model} onChange={(e) => setModel(e.target.value)} />
            <datalist id={modelsId}>
              {preset?.models.map((m) => <option key={m} value={m} />)}
            </datalist>
          </label>
          <label className="field">
            {t('settings.llm.key')}
            <input className="input" type="password" autoComplete="new-password" spellCheck={false}
              placeholder={keepsKey ? t('settings.llm.keyKept') : undefined} value={key} onChange={(e) => setKey(e.target.value)} />
          </label>
        </div>
        {error && <div className="set-error" role="alert">{error}</div>}
        {result && <div className="set-ok" role="status">{result}</div>}
        <div className="set-inline">
          <button className="btn primary" disabled={!!busy || !changed || !endpoint.trim() || !model.trim() || (!key.trim() && !keepsKey)}>
            {busy === 'save' && <span className="spinner" />} {t('common.actions.save')}
          </button>
          <button type="button" className="btn" disabled={!!busy || !llm.ready || changed} onClick={test}>
            {busy === 'test' && <span className="spinner" />} {t('settings.llm.test')}
          </button>
          {llm.saved && (
            <button type="button" className="btn ghost" disabled={!!busy} onClick={clear}>
              {t(llm.defaultKeySet ? 'settings.llm.useDefault' : 'settings.llm.clear')}
            </button>
          )}
        </div>
        <small>{t('settings.llm.privacy')}</small>
      </Row>
    </form>
  )
}
