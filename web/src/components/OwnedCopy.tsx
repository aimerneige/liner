import { Check } from 'lucide-react'
import { useState } from 'react'
import { api, type AlbumDetail, type OwnedCopy } from '../api/client'
import { useI18n, useT } from '../i18n'
import { fmtPrice } from '../lib/format'
import { fmtReleaseDate } from '../lib/releaseDate'
import { toast } from '../store/ui'
import { Combobox } from './Combobox'
import { confirmDialog } from './ConfirmDialog'

const CURRENCIES = ['CNY', 'JPY', 'USD', 'EUR', 'GBP', 'HKD', 'TWD', 'KRW']
/** the grades records are sold by; anything else may be written */
const CONDITIONS = ['Sealed', 'M', 'NM', 'VG+', 'VG', 'G+', 'G', 'F', 'P']

/** the currency used last, as the next record is likely bought with it too */
const CURRENCY = 'liner.currency'

/** The disc somebody has of the album: whether there is one, and how it came home. */
export function CopyForm({ album, onSaved }: { album: AlbumDetail; onSaved: () => Promise<void> }) {
  const t = useT()
  const [have, setHave] = useState(!!album.copy)
  const [f, setF] = useState<OwnedCopy>(() => album.copy ?? {})
  const [saving, setSaving] = useState(false)
  const set = (k: keyof OwnedCopy) => (v: string) => setF((f) => ({ ...f, [k]: v }))
  const text = (k: keyof OwnedCopy) => ({ className: 'input', name: k, value: f[k] ?? '', onChange: (e: { target: { value: string } }) => set(k)(e.target.value) })
  const currency = f.currency ?? localStorage.getItem(CURRENCY) ?? ''

  const save = async () => {
    const lost = !have && Object.values(album.copy ?? {}).some(Boolean)
    if (lost && !(await confirmDialog(t('library.collection.removeConfirm'), { danger: true }))) return
    setSaving(true)
    try {
      if (have) {
        await api.saveCopy(album.id, { ...f, currency })
        if (f.price && currency) localStorage.setItem(CURRENCY, currency)
      } else await api.deleteCopy(album.id)
      await onSaved()
      toast(t('common.actions.saved'), 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="ed-grid">
      <p className="faint ed-hint">{t('library.collection.hint')}</p>
      <label className="ed-check span2">
        <input type="checkbox" name="owned" checked={have} onChange={(e) => setHave(e.target.checked)} />
        <span>{t('library.collection.have')}</span>
      </label>
      {have && (
        <>
          <label className="field">
            {t('library.collection.purchased')}
            <input {...text('purchased')} placeholder="YYYY-MM-DD" maxLength={10} />
          </label>
          <label className="field">
            {t('library.collection.shop')}
            <input {...text('shop')} maxLength={200} />
          </label>
          <label className="field">
            {t('library.collection.price')}
            <input {...text('price')} inputMode="decimal" maxLength={17} />
          </label>
          <label className="field">
            {t('library.collection.currency')}
            <Combobox name="currency" value={currency} options={CURRENCIES} onChange={(v) => set('currency')(v.toUpperCase())} maxLength={3} />
          </label>
          <label className="field">
            {t('library.collection.condition')}
            <Combobox name="condition" value={f.condition ?? ''} options={CONDITIONS} onChange={set('condition')} maxLength={100} />
          </label>
          <label className="field">
            {t('library.collection.location')}
            <input {...text('location')} maxLength={200} />
          </label>
          <label className="field span2">
            {t('library.collection.note')}
            <textarea {...text('note')} className="textarea" style={{ fontFamily: 'var(--font)', fontSize: 14 }} rows={3} maxLength={5000} />
          </label>
        </>
      )}
      <div className="span2" style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <button className="btn primary" onClick={() => void save()} disabled={saving || (!have && !album.copy)}>
          {saving ? <span className="spinner" /> : <Check size={16} />} {t('common.actions.save')}
        </button>
      </div>
    </div>
  )
}

/** The same on the album's page; nothing when nothing is known. */
export function CopyDetails({ copy }: { copy: OwnedCopy }) {
  const { t, locale } = useI18n()
  const rows = (
    [
      ['purchased', copy.purchased && fmtReleaseDate(copy.purchased, locale)],
      ['price', copy.price && fmtPrice(copy.price, copy.currency, locale)],
      ['shop', copy.shop],
      ['condition', copy.condition],
      ['location', copy.location],
      ['note', copy.note],
    ] as const
  ).filter(([, v]) => v)
  if (!rows.length) return null
  return (
    <div className="album-copy">
      <div className="section-title">{t('library.collection.title')}</div>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{t(`library.collection.${k}`)}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
