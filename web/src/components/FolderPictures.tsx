import { Check, FolderPlus } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { api, type FolderPicture } from '../api/client'
import { useT } from '../i18n'
import { PickDialog } from './PickDialog'
import './originals.css'

/** pictures by the subfolder they are in, "" for the folder itself */
function bySubfolder(list: FolderPicture[]) {
  const groups = new Map<string, FolderPicture[]>()
  for (const p of list) {
    const dir = p.name.slice(0, Math.max(0, p.name.lastIndexOf('/')))
    groups.set(dir, [...(groups.get(dir) ?? []), p])
  }
  return [...groups]
}

/** Chooses pictures that lie beside the album's music files, to copy them to its originals. */
export function FolderPictures({ albumId, open, onClose, onPick }: { albumId: string; open: boolean; onClose: () => void; onPick: (list: FolderPicture[]) => void }) {
  const t = useT()
  const [found, setFound] = useState<{ folder: string; pictures: FolderPicture[] }>()
  const [error, setError] = useState('')
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set())

  useEffect(() => {
    // also when it closes, so that it does not open with an old list
    setFound(undefined)
    setError('')
    setTicked(new Set())
    if (!open) return
    let alive = true
    api
      .folderPictures(albumId)
      .then((r) => alive && setFound(r))
      .catch((e) => alive && setError((e as Error).message))
    return () => {
      alive = false
    }
  }, [albumId, open])

  const groups = useMemo(() => bySubfolder(found?.pictures ?? []), [found])
  const chosen = found?.pictures.filter((p) => ticked.has(p.path)) ?? []
  const toggle = (list: FolderPicture[], on: boolean) => {
    const next = new Set(ticked)
    for (const p of list) {
      if (on && !p.added) next.add(p.path)
      else next.delete(p.path)
    }
    setTicked(next)
  }

  return (
    <PickDialog
      open={open}
      square
      label={t('packaging.prints.fromFolder')}
      title={t('packaging.prints.fromFolder')}
      subtitle={t('packaging.prints.folderHint')}
      onClose={onClose}
      head={
        groups.length > 0 && (
          <div className="orig-pick-bar folder">
            <span className="faint">{found?.folder}</span>
            <button type="button" className="btn primary sm" disabled={!chosen.length} onClick={() => onPick(chosen)}>
              <FolderPlus size={14} /> {t('packaging.prints.addChosen', { count: chosen.length })}
            </button>
          </div>
        )
      }
    >
      {error && <div className="empty pick-empty">{error}</div>}
      {!found && !error && (
        <div className="empty pick-empty">
          <span className="spinner" />
        </div>
      )}
      {found && !groups.length && <div className="empty pick-empty">{t('packaging.prints.folderEmpty')}</div>}
      {groups.map(([dir, list]) => {
        const free = list.filter((p) => !p.added)
        const all = free.length > 0 && free.every((p) => ticked.has(p.path))
        return [
          <div key={'dir:' + dir} className="pick-section orig-folder">
            <span>{dir || found?.folder.split('/').pop()}</span>
            <label>
              <input type="checkbox" checked={all} disabled={!free.length} onChange={(e) => toggle(free, e.target.checked)} />
              {t('tags.selectAll')}
            </label>
          </div>,
          ...list.map((p) => {
            const on = ticked.has(p.path)
            const file = p.name.slice(p.name.lastIndexOf('/') + 1)
            return (
              <button
                key={p.path}
                type="button"
                className={'orig-pick' + (on ? ' on' : '')}
                data-path={p.path}
                disabled={p.added}
                aria-pressed={on}
                title={p.added ? t('packaging.prints.alreadyAdded') : undefined}
                onClick={() => toggle([p], !on)}
              >
                <img src={p.url} alt="" loading="lazy" />
                <span title={file}>{file}</span>
                {(on || p.added) && (
                  <i className={on ? 'no' : undefined}>
                    <Check size={12} />
                  </i>
                )}
              </button>
            )
          }),
        ]
      })}
    </PickDialog>
  )
}
