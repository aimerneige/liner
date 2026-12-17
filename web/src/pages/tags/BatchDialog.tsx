import { useState } from 'react'
import type { FileTags, TagFile } from '../../api/client'
import { useT } from '../../i18n'
import { fieldName, parse } from './fields'
import { Modal } from './Modal'

const FIELDS = ['ALBUM', 'ALBUMARTIST', 'ARTIST', 'DATE', 'GENRE', 'DISCNUMBER'] as const

/** Set the same value on many files, or renumber them. */
export function BatchDialog({
  files,
  common,
  onApply,
  onClose,
}: {
  files: TagFile[]
  /** the value shared by every target file, per field (null when they differ) */
  common: (key: string) => string | null
  onApply: (updates: Record<string, FileTags>) => void
  onClose: () => void
}) {
  const t = useT()
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(FIELDS.map((k) => [k, common(k) ?? ''])))
  const [on, setOn] = useState<Record<string, boolean>>({})
  const [comp, setComp] = useState<'keep' | 'yes' | 'no'>('keep')
  const [number, setNumber] = useState(false)

  const apply = () => {
    const up: Record<string, FileTags> = {}
    files.forEach((f, i) => {
      const tags: FileTags = {}
      for (const k of FIELDS) if (on[k]) tags[k] = parse(vals[k])
      if (comp === 'yes') tags.COMPILATION = ['1']
      if (comp === 'no') tags.COMPILATION = []
      if (number) tags.TRACKNUMBER = [String(i + 1)]
      if (Object.keys(tags).length) up[f.path] = tags
    })
    onApply(up)
    onClose()
  }
  const any = FIELDS.some((k) => on[k]) || comp !== 'keep' || number

  return (
    <Modal
      title={t('tags.batch.title', { count: files.length })}
      onClose={onClose}
      footer={
        <>
          <span className="spacer" />
          <button className="btn" onClick={onClose}>
            {t('common.actions.cancel')}
          </button>
          <button className="btn primary" disabled={!any} onClick={apply}>
            {t('tags.apply')}
          </button>
        </>
      }
    >
      <p className="faint tg-small">{t('tags.batch.help')}</p>
      <div className="tg-batch">
        {FIELDS.map((k) => (
          <label key={k} className="tg-batch-row">
            <input type="checkbox" checked={!!on[k]} onChange={(e) => setOn({ ...on, [k]: e.target.checked })} />
            <span>{fieldName(t, k)}</span>
            <input
              className="input"
              value={vals[k]}
              placeholder={common(k) === null ? t('tags.batch.differs') : t('tags.emptyValue')}
              onChange={(e) => {
                setVals({ ...vals, [k]: e.target.value })
                setOn({ ...on, [k]: true })
              }}
            />
          </label>
        ))}
        <div className="tg-batch-row">
          <span />
          <span>{fieldName(t, 'COMPILATION')}</span>
          <select className="select" value={comp} onChange={(e) => setComp(e.target.value as typeof comp)}>
            <option value="keep">{t('tags.batch.keep')}</option>
            <option value="yes">{t('tags.batch.yes')}</option>
            <option value="no">{t('tags.batch.no')}</option>
          </select>
        </div>
        <label className="tg-batch-row">
          <input type="checkbox" checked={number} onChange={(e) => setNumber(e.target.checked)} />
          <span>{fieldName(t, 'TRACKNUMBER')}</span>
          <span className="faint">{t('tags.batch.renumber', { count: files.length })}</span>
        </label>
      </div>
    </Modal>
  )
}
