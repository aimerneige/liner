import { ArrowLeft, Check, ChevronDown, Copy, Settings2, Sparkles } from 'lucide-react'
import { useId, useState } from 'react'
import type { LyricsPayload } from '../api/client'
import { useI18n } from '../i18n'
import { configKey, readConfig, translationPresets, translationPrompt, validEndpoint, type TranslationConfig } from '../lyrics/ai'
import { COMMON_LANGS, langName } from '../lyrics/langs'
import { translateSong, useTranslating } from '../lyrics/translate'
import type { Lyrics } from '../lyrics/types'
import { toast, useUI } from '../store/ui'
import { Select } from './Select'
import './ai-translation.css'

/** the language to translate into; `taken` ones the song already has */
function Target({ value, onChange, taken = [] }: { value: string; onChange: (target: string) => void; taken?: readonly string[] }) {
  const { t, locale } = useI18n()
  const langs = COMMON_LANGS.includes(value) ? COMMON_LANGS : [value, ...COMMON_LANGS]
  return (
    <div className="ai-row">
      <span>{t('lyrics.ai.target')}</span>
      <Select value={value} onChange={onChange} aria-label={t('lyrics.ai.target')}
        options={langs.map((code) => ({
          value: code,
          label: taken.includes(code) ? `${langName(code, locale)} · ${t('lyrics.translations.exists')}` : langName(code, locale),
          text: langName(code, locale),
          disabled: taken.includes(code),
        }))} />
    </div>
  )
}

export function TranslationSettings({ initial, onSaved }: { initial?: TranslationConfig; onSaved?: (config: TranslationConfig) => void }) {
  const { t, locale } = useI18n()
  const username = useUI((s) => s.me?.username ?? '')
  const modelsId = useId()
  const [draft, setDraft] = useState(() => initial ?? readConfig(username, locale))
  const [error, setError] = useState('')
  const preset = translationPresets.find((p) => p.endpoint === draft.endpoint)
  const save = (clear = false) => {
    const config = { ...draft, endpoint: draft.endpoint.trim(), model: draft.model.trim(), token: draft.token.trim() }
    if (!clear && (!validEndpoint(config.endpoint) || !config.model || !config.token)) {
      setError(t('lyrics.ai.configError'))
      return
    }
    try {
      if (clear) localStorage.removeItem(configKey(username))
      else localStorage.setItem(configKey(username), JSON.stringify(config))
    } catch {
      setError(t('lyrics.ai.storageError'))
      return
    }
    const saved = readConfig(username, locale)
    setDraft(saved)
    setError('')
    onSaved?.(saved)
    toast(t(clear ? 'common.actions.deleted' : 'common.actions.saved'), 'success')
  }
  return (
    <div className="ai-settings">
      <div className="ai-note">{t('lyrics.ai.privacy')}</div>
      <Target value={draft.target} onChange={(target) => setDraft({ ...draft, target })} />
      <div className="ai-presets">
        {translationPresets.map(({ name, endpoint, model }) => (
          <button key={name} type="button" className="btn sm" aria-pressed={preset?.name === name}
            onClick={() => {
              if (draft.endpoint !== endpoint) setDraft({ ...draft, endpoint, model, token: '' })
              setError('')
            }}>
            {name}
          </button>
        ))}
      </div>
      <label className="field">
        {t('lyrics.ai.endpoint')}
        <input className="input" type="url" value={draft.endpoint} spellCheck={false} autoComplete="off"
          onChange={(e) => setDraft({ ...draft, endpoint: e.target.value, token: '' })} />
      </label>
      <div className="ai-fields">
        <label className="field">
          {t('lyrics.ai.model')}
          <input className="input" value={draft.model} list={preset?.name === 'DeepSeek' ? modelsId : undefined} autoComplete="off" spellCheck={false}
            onChange={(e) => setDraft({ ...draft, model: e.target.value })} />
          <datalist id={modelsId}>
            <option value="deepseek-flash" />
            <option value="deepseek-v4-pro" />
          </datalist>
        </label>
        <label className="field">
          API Token
          <input className="input" type="password" value={draft.token} autoComplete="off" spellCheck={false}
            onChange={(e) => setDraft({ ...draft, token: e.target.value })} />
        </label>
      </div>
      <label className="ai-auto">
        <input type="checkbox" checked={draft.auto} onChange={(e) => setDraft({ ...draft, auto: e.target.checked })} />
        {t('lyrics.ai.auto')}
      </label>
      {error && <div className="ai-error" role="alert">{error}</div>}
      <div className="ai-row">
        <button className="btn sm ghost" onClick={() => save(true)}>{t('common.actions.clear')}</button>
        <button className="btn sm primary" onClick={() => save()}><Check size={14} />{t('common.actions.save')}</button>
      </div>
    </div>
  )
}

interface Props {
  songId: string
  source: LyricsPayload
  lyrics: Lyrics
  onSaved: (p: LyricsPayload) => void
  onBack: () => void
}

export function AITranslation({ songId, source, lyrics, onSaved, onBack }: Props) {
  const { t, locale } = useI18n()
  const username = useUI((s) => s.me?.username ?? '')
  const taken = (source.translations ?? []).map((tr) => tr.lang)
  const [config, setConfig] = useState(() => readConfig(username, locale))
  // the configured language, unless the song already has it
  const [target, setTarget] = useState(() =>
    [config.target, locale, 'en', ...COMMON_LANGS].find((l) => !taken.includes(l)) ?? config.target)
  const [settings, setSettings] = useState(false)
  const [result, setResult] = useState('')
  const [error, setError] = useState('')
  const [showPrompt, setShowPrompt] = useState(false)
  const busy = useTranslating(songId)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(translationPrompt(lyrics, target))
      toast(t('lyrics.ai.copied'), 'success')
    } catch {
      setShowPrompt(true)
    }
  }
  const translate = async (input: string | TranslationConfig) => {
    setError('')
    try {
      const p = await translateSong(songId, source, lyrics, target, input)
      if (p) {
        onSaved(p)
        toast(t('lyrics.panel.saved'), 'success')
      }
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <div className="ai-translation">
      <div className="ai-row">
        <button className="btn sm ghost" onClick={onBack} disabled={busy}><ArrowLeft size={15} />{t('common.actions.back')}</button>
        <strong><Sparkles size={16} />{t('lyrics.ai.title')}</strong>
      </div>
      <div className="ai-note">{t('lyrics.ai.shared')}</div>
      {!settings && <Target value={target} taken={taken} onChange={(l) => { setTarget(l); setError('') }} />}
      <div className="ai-api">
        <div className="ai-row">
          <button className="btn sm ghost ai-toggle" aria-expanded={settings} disabled={busy} onClick={() => setSettings(!settings)}>
            <Settings2 size={15} />{t('lyrics.ai.settings')}
            <ChevronDown size={14} />
          </button>
          {!settings && config.token && (
            <button className="btn sm primary" disabled={busy} onClick={() => void translate(config)}>
              <Sparkles size={15} />{t('lyrics.ai.run')}
            </button>
          )}
        </div>
        {settings ? <TranslationSettings initial={config} onSaved={(saved) => {
          setConfig(saved)
          if (!taken.includes(saved.target)) setTarget(saved.target)
          setSettings(false)
          setError('')
        }} />
          : config.token && <div className="ai-note">{config.model} · {config.endpoint}</div>}
      </div>
      {busy && <div role="status"><span className="spinner" /> {t('lyrics.ai.busy')}</div>}
      {error && <div className="ai-error" role="alert">{error}</div>}
      <div className="ai-row">
        <strong>{t('lyrics.ai.manual')}</strong>
        <button className="btn sm" onClick={() => void copy()}><Copy size={14} />{t('lyrics.ai.copy')}</button>
      </div>
      {showPrompt && <label className="field">
        {t('lyrics.ai.fallback')}
        <textarea className="textarea" readOnly onFocus={(e) => e.target.select()} value={translationPrompt(lyrics, target)} />
      </label>}
      <textarea className="textarea" rows={7} aria-label={t('lyrics.ai.paste')} placeholder={t('lyrics.ai.paste')}
        value={result} spellCheck={false} disabled={busy} onChange={(e) => { setResult(e.target.value); setError('') }} />
      <button className="btn primary" disabled={busy || !result.trim()} onClick={() => void translate(result)}>
        <Check size={16} />{t('lyrics.ai.apply')}
      </button>
    </div>
  )
}
