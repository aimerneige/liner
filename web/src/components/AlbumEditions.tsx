import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, type AlbumDetail, type Editions } from '../api/client'
import { useT } from '../i18n'
import { albumCache } from '../lib/cache'
import { editionsInput } from '../lib/editions'
import { toast } from '../store/ui'
import { confirmDialog } from './ConfirmDialog'
import { Select } from './Select'

/**
 * Two editions of an album whose tags are alike arrive as one album. Here each
 * folder's songs get a label, and every label becomes an album. Nothing is
 * shown for an album with a single folder.
 */
export function AlbumEditions({ album, onChanged }: { album: AlbumDetail; onChanged: () => Promise<void> }) {
  const t = useT()
  const navigate = useNavigate()
  const [data, setData] = useState<Editions>()
  const [labels, setLabels] = useState<string[]>([])
  const [main, setMain] = useState(0)
  const [busy, setBusy] = useState(false)

  const take = (d: Editions) => {
    setData(d)
    setLabels(d.groups.map((g) => g.label))
    setMain(Math.max(0, d.groups.findIndex((g) => g.album === d.base)))
  }
  useEffect(() => {
    let alive = true
    api
      .editions(album.id)
      .then((d) => alive && take(d))
      .catch((e) => alive && toast((e as Error).message, 'error'))
    return () => {
      alive = false
    }
  }, [album.id])

  if (!data || (data.groups.length < 2 && !data.split)) return null
  const input = editionsInput(data, labels, main)
  const dirty = labels.some((l, i) => l.trim() !== data.groups[i].label)

  const save = async (next: typeof input) => {
    setBusy(true)
    try {
      const d = await api.saveEditions(album.id, next)
      take(d)
      albumCache.delete(album.id)
      toast(t(d.split ? 'library.editions.saved' : 'library.editions.merged'))
      // the edition being edited may be gone
      if (d.groups.some((g) => g.album === album.id)) await onChanged()
      else navigate(`/album/${encodeURIComponent(d.base)}/edit`, { replace: true })
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const merge = async () => {
    if (await confirmDialog(t('library.editions.mergeConfirm'), { confirmLabel: t('library.editions.merge') })) await save({ main: '', editions: [] })
  }

  return (
    <form
      className="ed-editions"
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        if (input.editions.length) void save(input)
        else if (data.split) void merge()
      }}
    >
      <h3>{t('library.editions.title')}</h3>
      <p className="faint">{t('library.editions.hint')}</p>
      {data.groups.map((g, i) => (
        <div key={g.album + g.songs[0]} className="ed-edition">
          <div>
            <div className="ed-edition-folder">{g.folder || g.format}</div>
            <div className="faint">
              {g.folder && `${g.format} · `}
              {t('library.import.songs', { count: g.songs.length })}
              {` · ${g.titles.slice(0, 2).join(' / ')}`}
            </div>
          </div>
          <input
            className="input"
            value={labels[i] ?? ''}
            maxLength={100}
            placeholder={t('library.editions.label')}
            aria-label={`${t('library.editions.label')}: ${g.folder || g.format}`}
            onChange={(e) => setLabels(labels.map((l, j) => (j === i ? e.target.value : l)))}
          />
        </div>
      ))}
      {!data.split && (
        <div className="ed-edition-main">
          <span>{t('library.editions.keep')}</span>
          <Select
            className="select"
            aria-label={t('library.editions.keep')}
            value={String(main)}
            options={data.groups.map((g, i) => ({ value: String(i), label: [labels[i]?.trim(), g.folder || g.format].filter(Boolean).join(' · ') }))}
            onChange={(v) => setMain(Number(v))}
          />
        </div>
      )}
      <div className="ed-edition-actions">
        <button type="submit" className="btn sm primary" disabled={busy || !dirty || (!input.editions.length && !data.split)}>
          {t('common.actions.save')}
        </button>
        {data.split && (
          <button type="button" className="btn sm" disabled={busy} onClick={() => void merge()}>
            {t('library.editions.merge')}
          </button>
        )}
      </div>
    </form>
  )
}
