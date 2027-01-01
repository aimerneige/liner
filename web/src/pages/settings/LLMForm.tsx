import { Pencil, Plus, Trash2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { api, ApiError, type LLMModel, type ServerSettings } from '../../api/client'
import { confirmDialog } from '../../components/ConfirmDialog'
import { useT } from '../../i18n'
import { llmHost, setLLMs } from '../../lyrics/models'
import { toast } from '../../store/ui'
import { Row } from './parts'
import { Combobox } from '../../components/Combobox'

export const LLM_PRESETS = [
  { name: 'OpenAI', endpoint: 'https://api.openai.com/v1/chat/completions', models: [] as string[] },
  { name: 'DeepSeek', endpoint: 'https://api.deepseek.com/chat/completions', models: ['deepseek-flash', 'deepseek-v4-pro'] },
  // Google's own API; the server adds the model to the address
  { name: 'Gemini', endpoint: 'https://generativelanguage.googleapis.com/v1beta/models', models: ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-flash-latest'] },
]

/** models that restore scans; the first is what a new one starts with */
export const IMAGE_PRESETS = [
  { name: 'Gemini', endpoint: 'https://generativelanguage.googleapis.com/v1beta/models', models: ['gemini-nano-banana-3', 'gemini-3-pro-image', 'gemini-3.1-flash-image'] },
  { name: 'OpenAI', endpoint: 'https://api.openai.com/v1/images/edits', models: ['gpt-image-2.6-sunburst', 'gpt-image-2.6-flare'] },
]

/**
 * What the two kinds of models differ in. Few pictures are made at once anyway,
 * so an image model has no limit of its own to set.
 */
const KINDS = {
  llm: { presets: LLM_PRESETS, first: '', atOnce: true, save: api.saveLLM, setDefault: api.setDefaultLLM, remove: api.removeLLM },
  images: { presets: IMAGE_PRESETS, first: IMAGE_PRESETS[0].models[0], atOnce: false, save: api.saveImageModel, setDefault: api.setDefaultImageModel, remove: api.removeImageModel },
}
type Kind = keyof typeof KINDS

/** like the server's DefaultConcurrency and MaxConcurrency */
const CONCURRENCY = { usual: 3, max: 20 }

/** The models of a kind, one of them the default. Keys go to the server and never come back. */
export function LLMForm({ kind, settings, onSaved }: { kind: Kind; settings: ServerSettings; onSaved: (s: ServerSettings) => void }) {
  const t = useT()
  const llm = settings[kind]
  const { atOnce, setDefault, remove: drop } = KINDS[kind]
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
    const said = kind === 'llm' ? t('settings.llm.testOk', { reply: (await api.testLLM(m.id)).reply }) : (await api.testImageModel(m.id), t('settings.images.testOk'))
    setResult(`${m.model} · ${said}`)
  })
  const remove = async (m: LLMModel) => {
    if (!(await confirmDialog(t('settings.llm.removeConfirm', { model: m.model }), { danger: true, confirmLabel: t('settings.llm.clear') }))) return
    void act('remove', async () => {
      saved(await drop(m.id))
      setEditing(null)
    })
  }
  const edit = (m: LLMModel | 'new' | null) => {
    setError('')
    setResult('')
    setEditing(m)
  }

  return (
    <div className="llm-form" data-models={kind}>
      <Row stacked label={t(`settings.${kind}.title`)} hint={t(llm.models.length ? `settings.${kind}.hint` : `settings.${kind}.notConfigured`)}>
        {llm.models.length > 0 && (
          <div className="llm-list" role="radiogroup" aria-label={`${t(`settings.${kind}.title`)} · ${t('settings.llm.default')}`}>
            {llm.models.map((m) => (
              <div key={m.id} className="llm-model">
                <label>
                  <input type="radio" name={kind + '-default'} checked={m.id === llm.default} disabled={!!busy}
                    onChange={() => void act('default', async () => saved(await setDefault(m.id)))} />
                  <span>
                    <strong>{m.env ? t('settings.llm.fromEnv', { model: m.model }) : m.model}</strong>
                    <small>{llmHost(m)}{atOnce && ` · ${t('settings.llm.concurrency')} ${m.concurrency}`}</small>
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
          <ModelForm key={open === 'new' ? 'new' : open.id} kind={kind} model={open === 'new' ? undefined : open} known={[...settings.llm.models, ...settings.images.models]}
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
        <small>{t(`settings.${kind}.privacy`)}</small>
      </Row>
    </div>
  )
}

function ModelForm({ kind, model: old, known, onSaved, onCancel }: {
  kind: Kind
  /** the one to change; a new one without it */
  model?: LLMModel
  /** the models of every kind, whose keys are there */
  known: readonly LLMModel[]
  onSaved: (s: ServerSettings) => void
  onCancel?: () => void
}) {
  const t = useT()
  const { presets, first, atOnce: limited, save: send } = KINDS[kind]
  const [endpoint, setEndpoint] = useState(old?.endpoint ?? presets[0].endpoint)
  const [model, setModel] = useState(old?.model ?? first)
  const [key, setKey] = useState('')
  const [atOnce, setAtOnce] = useState(String(old?.concurrency ?? CONCURRENCY.usual))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const preset = presets.find((p) => p.endpoint === endpoint.trim())
  // a saved key works for its own endpoint only
  const keepsKey = known.some((m) => m.endpoint === endpoint.trim())
  const changed = !old || endpoint.trim() !== old.endpoint || model.trim() !== old.model || !!key.trim() || Number(atOnce) !== old.concurrency
  const concurrency = Number(atOnce)
  const allowed = Number.isInteger(concurrency) && concurrency >= 1 && concurrency <= CONCURRENCY.max

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const s = await send({ id: old?.id, endpoint: endpoint.trim(), model: model.trim(), key: key.trim(), concurrency })
      toast(t('common.actions.saved'), 'success')
      onSaved(s)
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'llmKeyRequired' ? t('settings.llm.keyRequired') : (e as Error).message)
      setBusy(false)
    }
  }

  return (
    <form noValidate onSubmit={(e) => void save(e)} className="llm-edit">
      <div className="set-inline">
        {presets.map((p) => (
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
        {t(`settings.${kind}.endpoint`)}
        <input className="input" type="url" inputMode="url" spellCheck={false} autoCapitalize="none" autoComplete="off"
          value={endpoint} onChange={(e) => setEndpoint(e.target.value)} />
      </label>
      <div className="set-inline">
        <label className="field">
          {t('settings.llm.model')}
          <Combobox spellCheck={false} autoCapitalize="none" autoComplete="off" options={preset?.models ?? []}
            value={model} onChange={setModel} />
        </label>
        <label className="field">
          {t('settings.llm.key')}
          <input className="input" type="password" autoComplete="new-password" spellCheck={false}
            placeholder={keepsKey ? t('settings.llm.keyKept') : undefined} value={key} onChange={(e) => setKey(e.target.value)} />
        </label>
      </div>
      {limited && (
        <label className="field">
          {t('settings.llm.concurrency')}
          <input className="input llm-at-once" type="number" min={1} max={CONCURRENCY.max} step={1} aria-invalid={!allowed}
            value={atOnce} onChange={(e) => setAtOnce(e.target.value)} />
          <small>{t('settings.llm.concurrencyHint', { max: CONCURRENCY.max })}</small>
        </label>
      )}
      {error && <div className="set-error" role="alert">{error}</div>}
      <div className="set-inline">
        <button className="btn primary" disabled={busy || !changed || !allowed || !endpoint.trim() || !model.trim() || (!key.trim() && !keepsKey)}>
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
