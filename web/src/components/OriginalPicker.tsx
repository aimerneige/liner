import { Check, Images, Scissors } from 'lucide-react'
import { useCallback, useState } from 'react'
import { api, sized, type Original } from '../api/client'
import { useT } from '../i18n'
import { toast } from '../store/ui'
import { PickDialog } from './PickDialog'
import './originals.css'

/**
 * Asks which of the album's originals to cut; null when none was chosen.
 * Several can be ticked for pages, in the order they are to be added.
 */
export function useOriginalPicker(albumId: string) {
  const t = useT()
  const [req, setReq] = useState<{ originals: Original[]; many: boolean; resolve: (r: Original[] | null) => void } | null>(null)
  const [open, setOpen] = useState(false)
  const [ticked, setTicked] = useState<Original[]>([])

  const pick = useCallback(
    async (many = false) => {
      let originals: Original[]
      try {
        originals = await api.originals(albumId)
      } catch (e) {
        toast((e as Error).message, 'error')
        return null
      }
      if (!originals.length) {
        toast(t('packaging.prints.none'))
        return null
      }
      setTicked([])
      setOpen(true)
      return new Promise<Original[] | null>((resolve) => setReq({ originals, many, resolve }))
    },
    [albumId, t],
  )
  const done = (chosen: Original[] | null) => {
    req?.resolve(chosen)
    setOpen(false)
  }

  const el = (
    <PickDialog
      open={open}
      square
      label={t('packaging.prints.pick')}
      title={t('packaging.prints.pick')}
      subtitle={t(req?.many ? 'packaging.prints.pickManyHint' : 'packaging.prints.pickHint')}
      onClose={() => done(null)}
      head={
        req?.many && (
          <div className="orig-pick-bar">
            <button type="button" className="btn primary sm" disabled={!ticked.length} onClick={() => done(ticked)}>
              <Scissors size={14} /> {t('packaging.prints.cutChosen', { count: ticked.length })}
            </button>
          </div>
        )
      }
    >
      {req?.originals.map((o) => {
        const at = ticked.indexOf(o)
        return (
          <button
            key={o.id}
            type="button"
            className={'orig-pick' + (at >= 0 ? ' on' : '')}
            data-original={o.id}
            aria-pressed={req.many ? at >= 0 : undefined}
            onClick={() => (req.many ? setTicked(at >= 0 ? ticked.filter((x) => x !== o) : [...ticked, o]) : done([o]))}
          >
            <img src={sized(o.url, 256)} alt="" loading="lazy" />
            <span title={o.name}>{o.name}</span>
            {o.uses.length > 0 && at < 0 && (
              <i title={t('packaging.release.filled')}>
                <Check size={12} />
              </i>
            )}
            {at >= 0 && <i className="no">{at + 1}</i>}
          </button>
        )
      })}
    </PickDialog>
  )
  return [pick, el] as const
}

export function PickOriginalButton({ disabled, onClick }: { disabled?: boolean; onClick: () => void }) {
  const t = useT()
  return (
    <button type="button" className="btn ghost sm" disabled={disabled} onClick={onClick}>
      <Images size={14} /> {t('packaging.prints.pick')}
    </button>
  )
}
