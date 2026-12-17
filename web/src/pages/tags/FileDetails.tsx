import { Plus, RotateCcw, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { tagsApi, type FileTags, type TagFile } from '../../api/client'
import { useT } from '../../i18n'
import { fmtTime } from '../../lib/format'
import { fieldName, fmtSize, isNamed, parse, same, show } from './fields'

/** Every tag of one file, its embedded cover and audio details. */
export function FileDetails({ file, tags, onSet }: { file: TagFile; tags: FileTags; onSet: (key: string, values: string[]) => void }) {
  const t = useT()
  const [nk, setNk] = useState('')
  const [nv, setNv] = useState('')
  const keys = [...new Set([...Object.keys(file.tags), ...Object.keys(tags)])].sort()
  return (
    <div className="tg-details">
      <div className="tg-details-side">
        {file.images > 0 ? (
          <img src={tagsApi.imageUrl(file.path, file.modTime)} alt={t('tags.details.cover')} />
        ) : (
          <div className="tg-noimg">{t('tags.details.noCover')}</div>
        )}
        <dl>
          <dt>{t('tags.details.format')}</dt>
          <dd>{file.format.toUpperCase()}</dd>
          <dt>{t('tags.details.duration')}</dt>
          <dd>{fmtTime(file.duration)}</dd>
          <dt>{t('tags.details.quality')}</dt>
          <dd>
            {file.sampleRate / 1000} kHz{file.bitDepth ? ` · ${file.bitDepth} bit` : ''} · {file.bitrate} kbps
          </dd>
          <dt>{t('tags.details.size')}</dt>
          <dd>{fmtSize(file.size)}</dd>
        </dl>
        <div className="faint tg-small tg-path">{file.path}</div>
      </div>
      <div className="tg-details-tags">
        {keys.map((k) => {
          const v = show(tags[k])
          const gone = !tags[k]
          const long = k === 'LYRICS' || k === 'UNSYNCEDLYRICS' || v.length > 80
          return (
            <div key={k} className={'tg-tag-row' + (same(file.tags[k], tags[k]) ? '' : ' dirty') + (gone ? ' gone' : '')}>
              <span className="tg-tag-key" title={k}>
                {fieldName(t, k)}
                {isNamed(k) && <small>{k}</small>}
              </span>
              {long ? (
                <textarea
                  className="textarea"
                  rows={Math.min(8, v.split('\n').length + 1)}
                  value={gone ? show(file.tags[k]) : v}
                  disabled={gone}
                  onChange={(e) => onSet(k, e.target.value ? [e.target.value] : [])}
                />
              ) : (
                <input className="input" value={gone ? show(file.tags[k]) : v} disabled={gone} onChange={(e) => onSet(k, parse(e.target.value))} />
              )}
              <button
                className="icon-btn sm"
                title={gone ? t('tags.details.restoreTag') : t('tags.details.removeTag')}
                aria-label={gone ? t('tags.details.restoreTag') : t('tags.details.removeTag')}
                onClick={() => onSet(k, gone ? (file.tags[k] ?? []) : [])}
              >
                {gone ? <RotateCcw size={15} /> : <Trash2 size={15} />}
              </button>
            </div>
          )
        })}
        <form
          className="tg-tag-row add"
          onSubmit={(e) => {
            e.preventDefault()
            const k = nk.trim().toUpperCase()
            if (!k || !nv.trim()) return
            onSet(k, parse(nv))
            setNk('')
            setNv('')
          }}
        >
          <input className="input tg-mono" placeholder={t('tags.details.newKey')} value={nk} onChange={(e) => setNk(e.target.value)} />
          <input className="input" placeholder={t('tags.details.newValue')} value={nv} onChange={(e) => setNv(e.target.value)} />
          <button className="icon-btn sm" title={t('tags.details.add')} aria-label={t('tags.details.add')}>
            <Plus size={15} />
          </button>
        </form>
      </div>
    </div>
  )
}
