import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { api, type LLMSettings, type Original } from '../api/client'
import { useT } from '../i18n'
import { springs } from '../lib/motion'
import { llmHost, llmLabel } from '../lyrics/models'
import { toast } from '../store/ui'
import { Select } from './Select'
import './originals.css'

interface Props {
  albumId: string
  /** the scans to work on; the dialog is open while there are any */
  scans: Original[]
  onClose: () => void
  /** the server works on them now */
  onStarted: () => void
}

/** Asks which image model is to restore scans, and how. */
export function RestoreDialog(p: Props) {
  return createPortal(<AnimatePresence>{p.scans.length > 0 && <Dialog {...p} />}</AnimatePresence>, document.body)
}

function Dialog({ albumId, scans, onClose, onStarted }: Props) {
  const t = useT()
  const [models, setModels] = useState<LLMSettings>()
  const [picked, setPicked] = useState('')
  const [way, setWay] = useState<'redraw' | 'upscale'>('redraw')
  // the result is not to be smaller than the scan
  const [size, setSize] = useState<2 | 4>(scans.some((o) => Math.max(o.width, o.height) > 2048) ? 4 : 2)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const model = models?.models.find((m) => m.id === (picked || models.default))
  const upscale = way === 'upscale' && !!model?.upscale

  useEffect(() => {
    let alive = true
    api.settings().then((s) => alive && setModels(s.images), (e) => alive && setError((e as Error).message))
    return () => {
      alive = false
    }
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // an open list of the dialog closes first
      if (e.key !== 'Escape' || busy || document.querySelector('.ui-select-pop')) return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, busy])

  const start = async () => {
    if (!model) return
    setBusy(true)
    for (const o of scans) {
      try {
        await api.restoreOriginal(albumId, o.id, { model: model.id, upscale: upscale || undefined, size })
      } catch (e) {
        toast(`${o.name}: ${(e as Error).message}`, 'error')
      }
    }
    onStarted()
    onClose()
  }

  return (
    <motion.div className="confirm-wrap" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }}>
      <div className="scrim" onClick={() => !busy && onClose()} />
      <motion.div
        className="confirm-modal wide restore"
        role="dialog"
        aria-modal="true"
        aria-labelledby="restore-title"
        aria-describedby="restore-hint"
        initial={{ opacity: 0, y: 14, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.97, transition: { duration: 0.14 } }}
        transition={springs.pop}
      >
        <h2 id="restore-title">{t('packaging.ai.title')}</h2>
        <p className="faint restore-what">{scans.length === 1 ? scans[0].name : t('packaging.ai.scans', { count: scans.length })}</p>
        <p id="restore-hint">{t('packaging.ai.hint')}</p>
        {error && <div className="set-error" role="alert">{error}</div>}
        {!models && !error && <span className="spinner" />}
        {models && !model && (
          <p className="restore-none" role="status">
            {t('common.errors.imageModelMissing')}
          </p>
        )}
        {models && model && (
          <div className="restore-options">
            {model.upscale && (
              <div role="radiogroup" aria-label={t('packaging.ai.way')} className="restore-ways">
                {(['redraw', 'upscale'] as const).map((w) => (
                  <label key={w}>
                    <input type="radio" name="restore-way" checked={way === w} disabled={busy} onChange={() => setWay(w)} />
                    <span>
                      <strong>{t(`packaging.ai.${w}`)}</strong>
                      <small>{t(`packaging.ai.${w}Hint`)}</small>
                    </span>
                  </label>
                ))}
              </div>
            )}
            <div className="restore-row">
              {models.models.length > 1 && (
                <label className="field">
                  {t('settings.llm.model')}
                  <Select<string>
                    value={model.id}
                    aria-label={t('settings.llm.model')}
                    disabled={busy}
                    onChange={setPicked}
                    options={models.models.map((m) => ({ value: m.id, label: llmLabel(m, models.models) }))}
                  />
                </label>
              )}
              <label className="field">
                {t('packaging.ai.size')}
                <Select<string>
                  value={String(size)}
                  aria-label={t('packaging.ai.size')}
                  disabled={busy}
                  onChange={(v) => setSize(v === '4' ? 4 : 2)}
                  options={['2', '4'].map((v) => ({ value: v, label: `${v}K` }))}
                />
              </label>
            </div>
            <small className="faint">{t('packaging.ai.sends', { model: model.model, host: llmHost(model) })}</small>
          </div>
        )}
        <div className="confirm-actions">
          <button type="button" className="btn" disabled={busy} onClick={onClose}>
            {t('common.actions.cancel')}
          </button>
          {models && !model ? (
            <Link className="btn primary" to="/settings/ai">
              {t('packaging.ai.addModel')}
            </Link>
          ) : (
            <button type="button" className="btn primary" disabled={busy || !model} onClick={() => void start()}>
              {busy && <span className="spinner" />} {t('packaging.ai.start')}
            </button>
          )}
        </div>
      </motion.div>
    </motion.div>
  )
}
