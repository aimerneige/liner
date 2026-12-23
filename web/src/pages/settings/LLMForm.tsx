import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { api, ApiError, type LLMModel, type LLMSettings, type ServerSettings } from '../../api/client'
import { confirmDialog } from '../../components/ConfirmDialog'
import { useT } from '../../i18n'
import { llmHost, setLLMs } from '../../lyrics/models'
import { toast } from '../../store/ui'
import { Row } from './parts'

export const LLM_PRESETS = [
  { name: 'OpenAI', endpoint: 'https://api.openai.com/v1/chat/completions', models: [] as string[] },
  { name: 'DeepSeek', endpoint: 'https://api.deepseek.com/chat/completions', models: ['deepseek-flash', 'deepseek-v4-pro'] },
  // Google's own API; the server adds the model to the address
  { name: 'Gemini', endpoint: 'https://generativelanguage.googleapis.com/v1beta/models', models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest'] },
]

/** The LLMs that translate lyrics, one of them the default. Keys go to the server and never come back. */
export function LLMForm({ llm, onSaved }: { llm: LLMSettings; onSaved: (s: ServerSettings) => void }) {
  const t = useT()
  // the one being changed, or a new one
  const [editing, setEditing] = useState<LLMModel | 'new' | null>(null)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [result, setResult] = useState('')
  const open = editing ?? (llm.models.length ? null : 'new')

  const act = async (what: string, fn: () => Promise<void>) => {
    setBusy(what)
    setError('')
    setResult('')
    try {
      await fn()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy('')
    }
  }
  const saved = (s: ServerSettings) => {
    setLLMs(s.llm)
    onSaved(s)
  }
  const test = (m: LLMModel) => void act('test ' + m.id, async () => {
    const r = await api.testLLM(m.id)
    setResult(`${m.model} · ${t('settings.llm.testOk', { reply: r.reply })}`)
  })
  const remove = async (m: LLMModel) => {
    if (!(await confirmDialog(t('settings.llm.removeConfirm', { model: m.model }), { danger: true, confirmLabel: t('settings.llm.clear') }))) return
    void act('remove', async () => {
      saved(await api.removeLLM(m.id))
      setEditing(null)
    })
  }
  const edit = (m: LLMModel | 'new' | null) => {
    setError('')
    setResult('')
    setEditing(m)
  }

  return (
    <div className="llm-form">
      <Row stacked label={t('settings.llm.title')} hint={t(llm.models.length ? 'settings.llm.hint' : 'settings.llm.notConfigured')}>
        {llm.models.length > 0 && (
          <div className="llm-list" role="radiogroup" aria-label={t('settings.llm.default')}>
            {llm.models.map((m) => (
              <div key={m.id} className="llm-model">
                <label>
                  <input type="radio" name="llm-default" checked={m.id === llm.default} disabled={!!busy}
                    onChange={() => void act('default', async () => saved(await api.setDefaultLLM(m.id)))} />
                  <span>
                    <strong>{m.env ? t('settings.llm.fromEnv', { model: m.model }) : m.model}</strong>
                    <small>{llmHost(m)}</small>
                  </span>
                  {m.id === llm.default && <span className="chip accent">{t('settings.llm.default')}</span>}
                </label>
                <button type="button" className="btn sm" disabled={!!busy} onClick={() => test(m)}>
                  {busy === 'test ' + m.id && <span className="spinner" />} {t('settings.llm.test')}
                </button>
                {!m.env && (
                  <>
                    <button type="button" className="icon-btn sm" disabled={!!busy} aria-label={`${t('common.actions.edit')} ${m.model}`} title={t('common.actions.edit')} onClick={() => edit(m)}>
                      <Pencil size={15} />
                    </button>
                    <button type="button" className="icon-btn sm" disabled={!!busy} aria-label={`${t('settings.llm.clear')} ${m.model}`} title={t('settings.llm.clear')} onClick={() => void remove(m)}>
                      <Trash2 size={15} />
                    </button>
                  </>
                )}
              </div>
            ))}
          </div>
        )}
        {error && <div className="set-error" role="alert">{error}</div>}
        {result && <div className="set-ok" role="status">{result}</div>}
        {open ? (
          <ModelForm key={open === 'new' ? 'new' : open.id} model={open === 'new' ? undefined : open} models={llm.models}
            onCancel={llm.models.length ? () => edit(null) : undefined}
            onSaved={(s) => {
              saved(s)
              edit(null)
            }} />
        ) : (
          <div className="set-inline">
            <button type="button" className="btn" disabled={!!busy} onClick={() => edit('new')}>
              <Plus size={15} /> {t('settings.llm.add')}
            </button>
          </div>
        )}
        <small>{t('settings.llm.privacy')}</small>
      </Row>
    </div>
  )
}

function ModelForm({ model: old, models, onSaved, onCancel }: {
  /** the one to change; a new one without it */
  model?: LLMModel
  models: readonly LLMModel[]
  onSaved: (s: ServerSettings) => void
  onCancel?: () => void
}) {
  const t = useT()
  const modelsId = useId()
  const [endpoint, setEndpoint] = useState(old?.endpoint ?? LLM_PRESETS[0].endpoint)
  const [model, setModel] = useState(old?.model ?? '')
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const preset = LLM_PRESETS.find((p) => p.endpoint === endpoint.trim())
  // a saved key works for its own endpoint only
  const keepsKey = models.some((m) => m.endpoint === endpoint.trim())
  const changed = !old || endpoint.trim() !== old.endpoint || model.trim() !== old.model || !!key.trim()

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const s = await api.saveLLM({ id: old?.id, endpoint: endpoint.trim(), model: model.trim(), key: key.trim() })
      toast(t('common.actions.saved'), 'success')
      onSaved(s)
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'llmKeyRequired' ? t('settings.llm.keyRequired') : (e as Error).message)
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(e) => void save(e)} className="llm-edit">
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
      <div className="set-inline">
        <button className="btn primary" disabled={busy || !changed || !endpoint.trim() || !model.trim() || (!key.trim() && !keepsKey)}>
          {busy && <span className="spinner" />} {t('common.actions.save')}
        </button>
        {onCancel && (
          <button type="button" className="btn ghost" disabled={busy} onClick={onCancel}>
            {t('common.actions.cancel')}
          </button>
        )}
      </div>
    </form>
  )
}
